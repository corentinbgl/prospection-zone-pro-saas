import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AccountStatus,
  AuthState,
  OrganizationRole,
  OrganizationSummary,
} from '@prospection/shared';
import { DataSource, In, IsNull, MoreThan, type EntityManager } from 'typeorm';
import type { UpdateOrganizationDto } from './auth.dto.js';
import { AuditLog, AuthSession, Organization, OrganizationMember } from './identity.entities.js';
import { publicProfile, type SessionContext } from './session.service.js';
import { Entitlements } from '../billing/entitlements.service.js';
import { Usage } from '../billing/usage.service.js';

function summary(org: Organization, member: OrganizationMember): OrganizationSummary {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    siret: org.siret,
    status: org.status,
    role: member.role,
  };
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly database: DataSource,
    private readonly rights: Entitlements,
    private readonly usage: Usage,
  ) {}

  async list(userId: string): Promise<OrganizationSummary[]> {
    const members = await this.database.manager.find(OrganizationMember, {
      where: { userId, status: 'ACTIVE' },
      order: { joinedAt: 'ASC', id: 'ASC' },
    });
    if (!members.length) return [];
    const organizations = await this.database.manager.findBy(Organization, {
      id: In(members.map((member) => member.organizationId)),
      status: 'ACTIVE',
    });
    const byId = new Map(organizations.map((org) => [org.id, org]));
    return members.flatMap((member) => {
      const org = byId.get(member.organizationId);
      return org ? [summary(org, member)] : [];
    });
  }

  private async membership(
    manager: EntityManager,
    userId: string,
    organizationId: string,
    roles?: readonly OrganizationRole[],
  ): Promise<OrganizationMember> {
    const member = await manager.findOneBy(OrganizationMember, {
      userId,
      organizationId,
      status: 'ACTIVE',
    });
    if (!member) throw new NotFoundException('Organisation introuvable.');
    if (roles && !roles.includes(member.role))
      throw new ForbiddenException('Permissions insuffisantes.');
    return member;
  }

  async get(
    userId: string,
    id: string,
    roles?: readonly OrganizationRole[],
  ): Promise<OrganizationSummary> {
    const org = await this.database.manager.findOneBy(Organization, { id, status: 'ACTIVE' });
    if (!org) throw new NotFoundException('Organisation introuvable.');
    return summary(org, await this.membership(this.database.manager, userId, id, roles));
  }

  async context({ user, session }: SessionContext): Promise<AuthState> {
    const available = await this.list(user.id);
    return {
      user: publicProfile(user),
      activeOrganization:
        available.find((org) => org.id === session.activeOrganizationId) ?? available[0] ?? null,
    };
  }

  async select(context: SessionContext, id: string): Promise<AuthState> {
    const activeOrganization = await this.database.transaction(async (manager) => {
      const org = await this.lockOrganization(manager, id);
      const member = await this.membership(manager, context.user.id, id);
      const changed = await manager.update(
        AuthSession,
        {
          id: context.session.id,
          userId: context.user.id,
          revokedAt: IsNull(),
          expiresAt: MoreThan(new Date()),
        },
        { activeOrganizationId: id },
      );
      if (!changed.affected) throw new UnauthorizedException('Session expirée ou révoquée.');
      return summary(org, member);
    });
    return { user: publicProfile(context.user), activeOrganization };
  }

  private async lockOrganization(manager: EntityManager, id: string): Promise<Organization> {
    const org = await manager.findOne(Organization, {
      where: { id, status: 'ACTIVE' },
      lock: { mode: 'pessimistic_write' },
    });
    if (!org) throw new NotFoundException('Organisation introuvable.');
    return org;
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateOrganizationDto,
  ): Promise<OrganizationSummary> {
    return this.database.transaction(async (manager) => {
      const org = await this.lockOrganization(manager, id);
      const member = await this.membership(manager, userId, id, ['OWNER']);
      if (dto.name === undefined && dto.siret === undefined) return summary(org, member);
      if (dto.name !== undefined) org.name = dto.name;
      if (dto.siret !== undefined) org.siret = dto.siret;
      const saved = await manager.save(Organization, org);
      await manager.insert(AuditLog, {
        action: 'ORGANIZATION_UPDATED',
        actorUserId: userId,
        organizationId: id,
        targetId: id,
      });
      return summary(saved, member);
    });
  }

  async setMemberAccess(
    actorUserId: string,
    organizationId: string,
    memberUserId: string,
    access: { role: OrganizationRole; status: AccountStatus },
  ): Promise<void> {
    await this.database.transaction(async (manager) => {
      // Serialize all membership changes through the same organization row.
      await this.lockOrganization(manager, organizationId);
      await this.membership(manager, actorUserId, organizationId, ['OWNER']);
      const member = await manager.findOneBy(OrganizationMember, {
        organizationId,
        userId: memberUserId,
      });
      if (!member) throw new NotFoundException('Membre introuvable.');
      if (member.role === access.role && member.status === access.status) return;
      if (member.status !== 'ACTIVE' && access.status === 'ACTIVE') {
        await this.rights.lock(manager, organizationId);
        const entitlement = await this.rights.effective(manager, organizationId);
        this.usage.check(await this.usage.view(manager, organizationId, entitlement, 'USERS'), 1);
      }
      if (
        member.role === 'OWNER' &&
        member.status === 'ACTIVE' &&
        (access.role !== 'OWNER' || access.status !== 'ACTIVE')
      ) {
        const owners = await manager.countBy(OrganizationMember, {
          organizationId,
          role: 'OWNER',
          status: 'ACTIVE',
        });
        if (owners <= 1)
          throw new ConflictException('Un propriétaire actif doit rester dans cette organisation.');
      }
      await manager.update(OrganizationMember, { id: member.id }, access);
      await manager.insert(AuditLog, {
        action: 'ROLE_CHANGED',
        actorUserId,
        organizationId,
        targetId: memberUserId,
      });
    });
  }
}
