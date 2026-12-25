import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ActiveSession, UserProfile } from '@prospection/shared';
import { DataSource, IsNull, LessThan, MoreThan, Not, type EntityManager } from 'typeorm';
import { AuditLog, AuthSession, User } from './identity.entities.js';
import { digest, opaqueSecret, sessionLifetime } from './security.js';

export interface SessionContext {
  session: AuthSession;
  user: User;
}

export function publicProfile(user: User): UserProfile {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    status: user.status,
    globalRole: user.globalRole,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

@Injectable()
export class SessionService {
  constructor(private readonly database: DataSource) {}

  async create(
    manager: EntityManager,
    userId: string,
    activeOrganizationId: string | null = null,
  ): Promise<string> {
    const secret = opaqueSecret();
    const now = new Date();
    await manager.insert(AuthSession, {
      userId,
      tokenHash: digest(secret),
      activeOrganizationId,
      expiresAt: new Date(now.getTime() + sessionLifetime),
      lastUsedAt: now,
    });
    return secret;
  }

  async read(secret: string | undefined): Promise<SessionContext> {
    if (!secret) throw new UnauthorizedException('Connexion requise.');
    const now = new Date();
    const session = await this.database.manager.findOneBy(AuthSession, {
      tokenHash: digest(secret),
      expiresAt: MoreThan(now),
      revokedAt: IsNull(),
    });
    if (!session) throw new UnauthorizedException('Session expirée ou révoquée.');

    const user = await this.database.manager.findOneBy(User, {
      id: session.userId,
      status: 'ACTIVE',
      emailVerifiedAt: Not(IsNull()),
    });
    if (!user) throw new UnauthorizedException('Connexion requise.');

    const lastUseThreshold = new Date(now.getTime() - 5 * 60 * 1000);
    if (session.lastUsedAt < lastUseThreshold) {
      await this.database.manager.update(
        AuthSession,
        {
          id: session.id,
          revokedAt: IsNull(),
          expiresAt: MoreThan(now),
          lastUsedAt: LessThan(lastUseThreshold),
        },
        { lastUsedAt: now },
      );
      session.lastUsedAt = now;
    }
    return { session, user };
  }

  async list({ user, session }: SessionContext): Promise<ActiveSession[]> {
    const sessions = await this.database.manager.find(AuthSession, {
      where: { userId: user.id, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
    });
    return sessions.map((item) => ({
      id: item.id,
      createdAt: item.createdAt.toISOString(),
      expiresAt: item.expiresAt.toISOString(),
      lastUsedAt: item.lastUsedAt.toISOString(),
      current: item.id === session.id,
    }));
  }

  async revoke({ user }: SessionContext, id: string): Promise<void> {
    await this.database.transaction(async (manager) => {
      const now = new Date();
      const revoked = await manager.update(
        AuthSession,
        {
          id,
          userId: user.id,
          revokedAt: IsNull(),
          expiresAt: MoreThan(now),
        },
        { revokedAt: now },
      );
      if (!revoked.affected) throw new NotFoundException('Session introuvable.');
      await manager.insert(AuditLog, {
        action: 'SESSION_REVOKED',
        actorUserId: user.id,
        targetId: id,
      });
    });
  }

  async rotatePrevious(manager: EntityManager, secret: string | undefined): Promise<void> {
    if (secret) {
      await manager.update(
        AuthSession,
        { tokenHash: digest(secret), revokedAt: IsNull() },
        {
          revokedAt: new Date(),
        },
      );
    }
  }

  async revokeAll(manager: EntityManager, userId: string): Promise<void> {
    await manager.update(AuthSession, { userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }
}
