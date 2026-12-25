import type { EntityManager } from 'typeorm';
export function auditBilling(
  tx: EntityManager,
  org: string | null,
  user: string | null,
  action: string,
  target: string | null,
  detail: object = {},
) {
  return tx.query(
    'INSERT INTO billing_audit_logs(organization_id,actor_id,action,target,detail) VALUES($1,$2,$3,$4,$5)',
    [org, user, action, target, JSON.stringify(detail)],
  );
}
