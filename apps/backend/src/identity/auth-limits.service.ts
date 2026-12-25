import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { digest } from './security.js';

type Operation = 'login' | 'register' | 'forgot' | 'resend' | 'change';
const limits: Record<Operation, number> = {
  login: 5,
  register: 8,
  forgot: 3,
  resend: 3,
  change: 5,
};

@Injectable()
export class AuthLimits {
  constructor(private readonly database: DataSource) {}

  async check(operation: Operation, ip: string, account: string): Promise<void> {
    await this.database.query(`
      DELETE FROM auth_rate_limits WHERE bucket IN (
        SELECT bucket FROM auth_rate_limits WHERE expires_at <= now() ORDER BY expires_at LIMIT 50
      )
    `);
    await this.count(digest(JSON.stringify([operation, ip])), 35);
    await this.count(digest(JSON.stringify([operation, ip, account])), limits[operation]);
  }

  private async count(bucket: string, limit: number): Promise<void> {
    const [row] = await this.database.query<{ hits: number }[]>(
      `
      INSERT INTO auth_rate_limits (bucket, hits, expires_at) VALUES ($1, 1, now() + interval '15 minutes')
      ON CONFLICT (bucket) DO UPDATE SET
        hits = CASE WHEN auth_rate_limits.expires_at <= now() THEN 1 ELSE least(auth_rate_limits.hits + 1, 36) END,
        expires_at = CASE WHEN auth_rate_limits.expires_at <= now() THEN excluded.expires_at ELSE auth_rate_limits.expires_at END
      RETURNING hits
    `,
      [bucket],
    );
    if (row.hits > limit) {
      throw new HttpException(
        'Trop de tentatives. Réessayez dans quelques minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
