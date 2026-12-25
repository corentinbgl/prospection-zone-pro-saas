import type { AccountStatus, GlobalRole, OrganizationRole } from '@prospection/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ type: 'varchar', length: 254 }) declare email: string;
  @Column({ name: 'password_hash', type: 'varchar', length: 180, select: false })
  declare passwordHash: string;
  @Column({ name: 'first_name', type: 'varchar', length: 100 }) declare firstName: string;
  @Column({ name: 'last_name', type: 'varchar', length: 100 }) declare lastName: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) declare phone: string | null;
  @Column({ type: 'varchar', length: 16, default: 'ACTIVE' }) declare status: AccountStatus;
  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  declare emailVerifiedAt: Date | null;
  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  declare lastLoginAt: Date | null;
  @Column({ name: 'global_role', type: 'varchar', length: 16, default: 'USER' })
  declare globalRole: GlobalRole;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) declare createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) declare updatedAt: Date;
}

@Entity('organizations')
export class Organization {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ type: 'varchar', length: 150 }) declare name: string;
  @Column({ type: 'varchar', length: 130 }) declare slug: string;
  @Column({ type: 'varchar', length: 14, nullable: true }) declare siret: string | null;
  @Column({ type: 'varchar', length: 16, default: 'ACTIVE' }) declare status: AccountStatus;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) declare createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) declare updatedAt: Date;
}

@Entity('organization_members')
export class OrganizationMember {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ name: 'user_id', type: 'uuid' }) declare userId: string;
  @Column({ name: 'organization_id', type: 'uuid' }) declare organizationId: string;
  @Column({ type: 'varchar', length: 16 }) declare role: OrganizationRole;
  @Column({ type: 'varchar', length: 16, default: 'ACTIVE' }) declare status: AccountStatus;
  @CreateDateColumn({ name: 'joined_at', type: 'timestamptz' }) declare joinedAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) declare updatedAt: Date;
}

@Entity('auth_sessions')
export class AuthSession {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ name: 'user_id', type: 'uuid' }) declare userId: string;
  @Column({ name: 'token_hash', type: 'varchar', length: 64 }) declare tokenHash: string;
  @Column({ name: 'active_organization_id', type: 'uuid', nullable: true })
  declare activeOrganizationId: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) declare createdAt: Date;
  @Column({ name: 'expires_at', type: 'timestamptz' }) declare expiresAt: Date;
  @Column({ name: 'last_used_at', type: 'timestamptz' }) declare lastUsedAt: Date;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  declare revokedAt: Date | null;
}

export type AuthTokenPurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';

@Entity('auth_tokens')
export class AuthToken {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ name: 'user_id', type: 'uuid' }) declare userId: string;
  @Column({ type: 'varchar', length: 24 }) declare purpose: AuthTokenPurpose;
  @Column({ name: 'token_hash', type: 'varchar', length: 64 }) declare tokenHash: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) declare createdAt: Date;
  @Column({ name: 'expires_at', type: 'timestamptz' }) declare expiresAt: Date;
  @Column({ name: 'used_at', type: 'timestamptz', nullable: true }) declare usedAt: Date | null;
}

export type AuditAction =
  | 'ACCOUNT_CREATED'
  | 'LOGIN_SUCCEEDED'
  | 'LOGIN_FAILED'
  | 'EMAIL_VERIFIED'
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGED'
  | 'SESSION_REVOKED'
  | 'ROLE_CHANGED'
  | 'ORGANIZATION_UPDATED';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ type: 'varchar', length: 32 }) declare action: AuditAction;
  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true }) declare actorUserId:
    string | null;
  @Column({ name: 'organization_id', type: 'uuid', nullable: true }) declare organizationId:
    string | null;
  @Column({ name: 'target_id', type: 'uuid', nullable: true }) declare targetId: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) declare createdAt: Date;
}

export const identityEntities = [
  User,
  Organization,
  OrganizationMember,
  AuthSession,
  AuthToken,
  AuditLog,
];
