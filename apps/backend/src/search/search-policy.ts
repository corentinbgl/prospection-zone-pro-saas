import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { OrganizationsService } from '../identity/organizations.service.js';
import type { SessionContext } from '../identity/session.service.js';
import { Entitlements } from '../billing/entitlements.service.js';
import { launchMode } from '../billing/modules.js';
import { digest } from '../identity/security.js';

@Injectable()
export class SearchPolicy {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly entitlements: Entitlements,
  ) {}

  async authorize(session: SessionContext, operation: 'read' | 'search' | 'export') {
    const { activeOrganization } = await this.organizations.context(session);
    if (!activeOrganization || (operation !== 'read' && activeOrganization.role === 'VIEWER')) {
      throw new ForbiddenException(
        'Cette opération requiert une organisation et les permissions correspondantes.',
      );
    }
    const access = await this.entitlements.authorize(activeOrganization.id, 'SEARCH');
    if (operation === 'export') this.entitlements.require(access, 'EXPORT');
    return { org: activeOrganization.id, user: session.user.id, access };
  }
  advanced(access: Awaited<ReturnType<Entitlements['effective']>>) {
    this.entitlements.require(access, 'ADVANCED_SEARCH');
  }
  async limitBrowse(org: string, free: boolean) {
    if (!launchMode()) return;
    const key = digest(JSON.stringify(['search-browse', org]));
    const limit = free ? 60 : 180;
    const [row] = await this.entitlements.database.query<{ hits: number }[]>(
      `
      INSERT INTO auth_rate_limits(bucket,hits,expires_at) VALUES($1,1,now()+interval '15 minutes')
      ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN auth_rate_limits.expires_at<=now() THEN 1 ELSE least(auth_rate_limits.hits+1,$2+1) END,
      expires_at=CASE WHEN auth_rate_limits.expires_at<=now() THEN excluded.expires_at ELSE auth_rate_limits.expires_at END
      RETURNING hits`,
      [key, limit],
    );
    if (row.hits > limit)
      throw new HttpException(
        'Limite de consultation atteinte. Réessayez dans quelques minutes ou utilisez l’export sous quota.',
        429,
      );
  }
}
