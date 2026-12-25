import type { EntityManager } from 'typeorm';
import type { PlanCode } from '@prospection/shared';

export async function grantTestPlan(
  tx: EntityManager,
  org: string,
  user: string,
  plan: Exclude<PlanCode, 'DECOUVERTE'> = 'BUSINESS',
) {
  await tx.query(
    `INSERT INTO entitlement_grants(organization_id,version_id,reason,admin_id,ends_at)
    SELECT $1,v.id,'Fixture de droits sur la base de test',$2,now()+interval '1 day'
    FROM plans p JOIN plan_versions v ON v.plan_id=p.id WHERE p.code=$3 ORDER BY v.version DESC LIMIT 1`,
    [org, user, plan],
  );
}
