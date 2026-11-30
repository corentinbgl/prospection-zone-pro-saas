import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { HealthResponse } from '@prospection/shared';
import { HealthService } from './health.service.js';

@ApiTags('Santé')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Vérifier la connexion à PostgreSQL' })
  @ApiOkResponse({
    description: 'PostgreSQL répond.',
    schema: { example: { status: 'ok', database: 'up' } satisfies HealthResponse },
  })
  @ApiServiceUnavailableResponse({
    description: 'PostgreSQL est indisponible.',
    schema: { example: { status: 'unavailable', database: 'down' } satisfies HealthResponse },
  })
  async getHealth(): Promise<HealthResponse> {
    const result = await this.health.check();
    if (result.status === 'unavailable') {
      throw new ServiceUnavailableException(result);
    }
    return result;
  }
}
