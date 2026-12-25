import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource, IsNull, MoreThan, QueryFailedError, type EntityManager } from 'typeorm';
import type { ChangePasswordDto, LoginDto, RegisterDto, ResetPasswordDto } from './auth.dto.js';
import { EmailService } from './email.service.js';
import {
  AuditLog,
  AuthSession,
  AuthToken,
  type AuthTokenPurpose,
  Organization,
  OrganizationMember,
  User,
} from './identity.entities.js';
import { digest, hashPassword, opaqueSecret, verifyPassword } from './security.js';
import { SessionService, type SessionContext } from './session.service.js';

const tokenDuration = {
  VERIFY_EMAIL: 24 * 60 * 60 * 1000,
  RESET_PASSWORD: 30 * 60 * 1000,
} satisfies Record<AuthTokenPurpose, number>;

function organizationSlug(name: string): string {
  const title =
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 90)
      .replace(/^-|-$/g, '') || 'organisation';
  return `${title}-${randomUUID()}`;
}

function invalidToken(): BadRequestException {
  return new BadRequestException('Lien invalide, expiré ou déjà utilisé.');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DataSource,
    private readonly sessions: SessionService,
    private readonly email: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<void> {
    const passwordHash = await hashPassword(dto.password);
    let token: string;
    try {
      token = await this.database.transaction(async (manager) => {
        const user = await manager.save(
          User,
          manager.create(User, {
            email: dto.email,
            passwordHash,
            firstName: dto.firstName,
            lastName: dto.lastName,
            status: 'ACTIVE',
            globalRole: 'USER',
          }),
        );
        const organization = await manager.save(
          Organization,
          manager.create(Organization, {
            name: dto.organizationName,
            slug: organizationSlug(dto.organizationName),
            status: 'ACTIVE',
          }),
        );
        await manager.insert(OrganizationMember, {
          userId: user.id,
          organizationId: organization.id,
          role: 'OWNER',
          status: 'ACTIVE',
        });
        await manager.insert(AuditLog, {
          action: 'ACCOUNT_CREATED',
          actorUserId: user.id,
          organizationId: organization.id,
          targetId: user.id,
        });
        return await this.issueToken(manager, user.id, 'VERIFY_EMAIL');
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        error.driverError.code === '23505' &&
        error.driverError.constraint === 'users_email_key'
      )
        return;
      throw error;
    }
    await this.email.sendAction(dto.email, 'VERIFY_EMAIL', token);
  }

  private credentials(manager: EntityManager) {
    return manager.createQueryBuilder(User, 'user').addSelect('user.passwordHash');
  }

  async login(dto: LoginDto, previousSecret: string | undefined): Promise<string> {
    const user = await this.credentials(this.database.manager)
      .where('user.email = :email', { email: dto.email })
      .getOne();
    const matches = await verifyPassword(dto.password, user?.passwordHash);
    if (!matches || user?.status !== 'ACTIVE' || !user.emailVerifiedAt) {
      await this.database.manager.insert(AuditLog, {
        action: 'LOGIN_FAILED',
        actorUserId: user?.id ?? null,
      });
      throw new UnauthorizedException('Identifiants invalides ou adresse email à vérifier.');
    }
    const secret = await this.database.transaction(async (manager) => {
      const current = await this.lockUser(manager, user.id);
      if (
        !current ||
        current.passwordHash !== user.passwordHash ||
        current.status !== 'ACTIVE' ||
        !current.emailVerifiedAt
      ) {
        return null;
      }

      await this.sessions.rotatePrevious(manager, previousSecret);
      const next = await this.sessions.create(manager, user.id);
      await manager.update(User, { id: user.id }, { lastLoginAt: new Date() });
      await manager.insert(AuditLog, { action: 'LOGIN_SUCCEEDED', actorUserId: user.id });
      return next;
    });
    if (!secret)
      throw new UnauthorizedException('Identifiants invalides ou adresse email à vérifier.');
    return secret;
  }

  private async lockUser(manager: EntityManager, id: string): Promise<User | null> {
    return this.credentials(manager)
      .where('user.id = :id', { id })
      .setLock('for_no_key_update')
      .getOne();
  }

  private async issueToken(
    manager: EntityManager,
    userId: string,
    purpose: AuthTokenPurpose,
  ): Promise<string> {
    const now = new Date();
    const token = opaqueSecret();
    await manager.update(AuthToken, { userId, purpose, usedAt: IsNull() }, { usedAt: now });
    await manager.insert(AuthToken, {
      userId,
      purpose,
      tokenHash: digest(token),
      expiresAt: new Date(now.getTime() + tokenDuration[purpose]),
    });
    return token;
  }

  async requestToken(email: string, purpose: AuthTokenPurpose): Promise<void> {
    const user = await this.database.manager.findOneBy(User, { email, status: 'ACTIVE' });
    if (!user) return;
    const token = await this.database.transaction(async (manager) => {
      const current = await this.lockUser(manager, user.id);
      if (
        current?.status !== 'ACTIVE' ||
        Boolean(current.emailVerifiedAt) !== (purpose === 'RESET_PASSWORD')
      )
        return null;
      return this.issueToken(manager, user.id, purpose);
    });
    if (token) await this.email.sendAction(email, purpose, token);
  }

  private async findToken(raw: string, purpose: AuthTokenPurpose): Promise<AuthToken> {
    const token = await this.database.manager.findOneBy(AuthToken, {
      tokenHash: digest(raw),
      purpose,
      usedAt: IsNull(),
      expiresAt: MoreThan(new Date()),
    });
    if (!token) throw invalidToken();
    return token;
  }

  private async consume(manager: EntityManager, token: AuthToken): Promise<void> {
    const now = new Date();
    const consumed = await manager.update(
      AuthToken,
      {
        id: token.id,
        usedAt: IsNull(),
        expiresAt: MoreThan(now),
      },
      { usedAt: now },
    );
    if (!consumed.affected) throw invalidToken();
  }

  async verifyEmail(raw: string): Promise<void> {
    const token = await this.findToken(raw, 'VERIFY_EMAIL');
    await this.database.transaction(async (manager) => {
      const user = await this.lockUser(manager, token.userId);
      if (user?.status !== 'ACTIVE' || user.emailVerifiedAt) throw invalidToken();
      await this.consume(manager, token);
      await manager.update(User, { id: user.id }, { emailVerifiedAt: new Date() });
      await manager.insert(AuditLog, { action: 'EMAIL_VERIFIED', actorUserId: user.id });
    });
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const token = await this.findToken(dto.token, 'RESET_PASSWORD');
    const passwordHash = await hashPassword(dto.password);
    await this.database.transaction(async (manager) => {
      const user = await this.lockUser(manager, token.userId);
      if (user?.status !== 'ACTIVE' || !user.emailVerifiedAt) throw invalidToken();
      await this.consume(manager, token);
      await manager.update(User, { id: user.id }, { passwordHash });
      await this.sessions.revokeAll(manager, user.id);
      await manager.insert(AuditLog, { action: 'PASSWORD_RESET', actorUserId: user.id });
    });
  }

  async changePassword({ user, session }: SessionContext, dto: ChangePasswordDto): Promise<string> {
    const credentials = await this.credentials(this.database.manager)
      .where('user.id = :id', { id: user.id })
      .getOne();
    if (!(await verifyPassword(dto.currentPassword, credentials?.passwordHash))) {
      throw new UnauthorizedException('Mot de passe actuel incorrect.');
    }
    const passwordHash = await hashPassword(dto.password);
    return this.database.transaction(async (manager) => {
      const current = await this.lockUser(manager, user.id);
      if (
        !current ||
        current.status !== 'ACTIVE' ||
        current.passwordHash !== credentials?.passwordHash
      ) {
        throw new UnauthorizedException('La session ou le mot de passe a changé.');
      }
      const activeSession = await manager.findOne(AuthSession, {
        where: {
          id: session.id,
          userId: user.id,
          revokedAt: IsNull(),
          expiresAt: MoreThan(new Date()),
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!activeSession) throw new UnauthorizedException('Session expirée ou révoquée.');

      await manager.update(User, { id: user.id }, { passwordHash });
      await manager.update(
        AuthToken,
        { userId: user.id, purpose: 'RESET_PASSWORD', usedAt: IsNull() },
        { usedAt: new Date() },
      );
      await this.sessions.revokeAll(manager, user.id);
      const secret = await this.sessions.create(
        manager,
        user.id,
        activeSession.activeOrganizationId,
      );
      await manager.insert(AuditLog, { action: 'PASSWORD_CHANGED', actorUserId: user.id });
      return secret;
    });
  }
}
