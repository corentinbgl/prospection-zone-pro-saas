import { DataSource } from 'typeorm';
import { AuditLog, User } from './identity.entities.js';
import { normalizeEmail } from './security.js';

export async function bootstrapSuperAdmin(database: DataSource, email: string): Promise<void> {
  await database.transaction(async (manager) => {
    // All invocations of the first-admin command share this transaction lock.
    await manager.query('SELECT pg_advisory_xact_lock(19830791, 1)');
    if (await manager.existsBy(User, { globalRole: 'SUPER_ADMIN' })) {
      throw new Error('Un super administrateur existe déjà.');
    }
    const user = await manager.findOne(User, {
      where: { email: normalizeEmail(email), status: 'ACTIVE' },
      lock: { mode: 'for_no_key_update' },
    });
    if (!user?.emailVerifiedAt)
      throw new Error('Le compte cible doit être actif et avoir vérifié son email.');

    await manager.update(User, { id: user.id }, { globalRole: 'SUPER_ADMIN' });
    await manager.insert(AuditLog, { action: 'ROLE_CHANGED', targetId: user.id });
  });
}
