import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PreserveLaunchSubscriptions1797984000000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      INSERT INTO billing_settings(key,value)
      SELECT 'launch_legacy:'||organization_id, stripe_subscription||':'||version_id
      FROM subscriptions WHERE source='STRIPE' AND stripe_subscription IS NOT NULL
      AND status IN ('ACTIVE','TRIAL','CANCEL_SCHEDULED','PAST_DUE')
      ON CONFLICT(key) DO NOTHING
    `);
  }
  async down(query: QueryRunner) {
    await query.query("DELETE FROM billing_settings WHERE key LIKE 'launch_legacy:%'");
  }
}
