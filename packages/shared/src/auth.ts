export type GlobalRole = 'USER' | 'SUPER_ADMIN';
export type OrganizationRole = 'OWNER' | 'MANAGER' | 'SALES' | 'VIEWER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE';

export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: AccountStatus;
  globalRole: GlobalRole;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  siret: string | null;
  status: AccountStatus;
  role: OrganizationRole;
}

export interface AuthState {
  user: UserProfile;
  activeOrganization: OrganizationSummary | null;
}

export interface ActiveSession {
  id: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string;
  current: boolean;
}
