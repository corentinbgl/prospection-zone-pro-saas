import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class StripeLock {
  constructor(private readonly db: DataSource) {}
  async run<T>(org: string, operation: () => Promise<T>): Promise<T> {
    const runner = this.db.createQueryRunner();
    await runner.connect();
    let taken = false;
    try {
      const {
        records: [row],
      } = await runner.query(
        'SELECT pg_try_advisory_lock(hashtextextended($1,56)) AS taken',
        [org],
        true,
      );
      taken = row.taken;
      if (!taken)
        throw new ConflictException('Une opération de facturation est déjà en cours. Réessayez.');
      return await operation();
    } finally {
      try {
        if (taken) await runner.query('SELECT pg_advisory_unlock(hashtextextended($1,56))', [org]);
      } finally {
        await runner.release();
      }
    }
  }
}
