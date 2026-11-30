import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { HealthResponse } from '@prospection/shared';

@Injectable()
export class HealthService {
  constructor(
    @InjectDataSource() private readonly database: { query(sql: string): Promise<unknown> },
  ) {}

  async check(): Promise<HealthResponse> {
    try {
      await this.database.query('SELECT 1');
      return { status: 'ok', database: 'up' };
    } catch {
      return { status: 'unavailable', database: 'down' };
    }
  }
}
