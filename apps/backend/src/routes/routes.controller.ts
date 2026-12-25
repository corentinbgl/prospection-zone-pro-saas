import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CrmStore } from '../crm/crm-store.js';
import { CurrentSession, GlobalAccess, GlobalRoleGuard, SessionGuard } from '../identity/access.js';
import { ApiMutation, ApiPrivate } from '../identity/api-models.js';
import type { SessionContext } from '../identity/session.service.js';
import { GeographyService } from '../search/geography/geography.service.js';
import { RouteCandidates } from './route-candidates.js';
import {
  RouteActionDto,
  RouteAddressQuery,
  RouteCalculateDto,
  RouteDateQuery,
  RouteDayDto,
  RouteInputDto,
  RouteLinkDto,
  RouteResultDto,
} from './route.dto.js';
import { RouteField } from './route-field.js';
import { RouteJobs } from './route-jobs.js';
import { RouteStore } from './route-store.js';
import { RoutesService } from './routes.service.js';
import { OsrmProvider } from './osrm.provider.js';
import { includedRecalculations, routeCapacity } from './route-planning.js';

const uuid = new ParseUUIDPipe({ version: '4' });
@ApiTags('Tournées commerciales')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('routes')
export class RoutesController {
  constructor(
    private readonly crm: CrmStore,
    private readonly routes: RouteStore,
    private readonly service: RoutesService,
    private readonly candidates: RouteCandidates,
    private readonly jobs: RouteJobs,
    private readonly field: RouteField,
    private readonly geography: GeographyService,
  ) {}
  @Get() async list(@CurrentSession() session: SessionContext) {
    return this.routes.list(await this.crm.authorize(session, 'read', 'ROUTES'));
  }
  @Get('preferences') async preferences(@CurrentSession() session: SessionContext) {
    return this.service.preferences(await this.crm.authorize(session, 'read', 'ROUTES'));
  }
  @Put('preferences') @ApiMutation() async savePreferences(
    @CurrentSession() session: SessionContext,
    @Body() dto: RouteDayDto,
  ) {
    return this.service.savePreferences(await this.crm.authorize(session, 'write', 'ROUTES'), dto);
  }
  @Get('appointments') async appointments(
    @CurrentSession() session: SessionContext,
    @Query() query: RouteDateQuery,
  ) {
    return this.candidates.appointments(
      await this.crm.authorize(session, 'read', 'ROUTES'),
      query.date,
    );
  }
  @Get('options') async options(@CurrentSession() session: SessionContext) {
    await this.crm.authorize(session, 'read', 'ROUTES');
    return {
      avoidTolls: process.env.ROUTING_OSRM_TOLLS === 'true',
      candidateLimit: routeCapacity(),
    };
  }
  @Post('addresses') @ApiMutation() async addresses(
    @CurrentSession() session: SessionContext,
    @Body() query: RouteAddressQuery,
  ) {
    await this.crm.authorize(session, 'write', 'ROUTES');
    return this.geography.routeAddresses(query.q);
  }
  @Post() @ApiMutation() async create(
    @CurrentSession() session: SessionContext,
    @Body() input: RouteInputDto,
  ) {
    return this.service.create(await this.crm.authorize(session, 'write', 'ROUTES'), input);
  }
  @Get(':id') async detail(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
  ) {
    return this.routes.detail(await this.crm.authorize(session, 'read', 'ROUTES'), id);
  }
  @Patch(':id') @ApiMutation() async edit(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: RouteInputDto,
  ) {
    return this.service.edit(await this.crm.authorize(session, 'write', 'ROUTES'), id, input);
  }
  @Post(':id/calculate') @ApiMutation() async calculate(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: RouteCalculateDto,
  ) {
    return this.jobs.queue(await this.crm.authorize(session, 'write', 'ROUTES'), id, input);
  }
  @Post(':id/state') @ApiMutation() async action(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: RouteActionDto,
  ) {
    return this.service.action(
      await this.crm.authorize(session, 'write', 'ROUTES'),
      id,
      input.action,
    );
  }
  @Get(':id/visits/:stop') async visit(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('stop', uuid) stop: string,
  ) {
    return this.field.context(await this.crm.authorize(session, 'read', 'ROUTES'), id, stop);
  }
  @Post(':id/visits/:stop') @ApiMutation() async record(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('stop', uuid) stop: string,
    @Body() input: RouteResultDto,
  ) {
    return this.field.record(await this.crm.authorize(session, 'write', 'ROUTES'), id, stop, input);
  }
  @Post(':id/visits/:stop/link') @ApiMutation() async link(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('stop', uuid) stop: string,
    @Body() input: RouteLinkDto,
  ) {
    return this.field.link(await this.crm.authorize(session, 'write', 'ROUTES'), id, stop, input);
  }
  @Get(':id/export.csv') async csv(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Query('notes') notes: string | undefined,
    @Res() response: Response,
  ) {
    const actor = await this.crm.authorize(session, 'read', 'ROUTES');
    await this.crm.authorize(session, 'manage', 'EXPORT');
    const csv = await this.field.csv(actor, id, notes === 'true');
    response
      .type('text/csv; charset=utf-8')
      .attachment('tournee-' + id + '.csv')
      .send(csv);
  }
}

@ApiTags('Administration technique des tournées')
@ApiPrivate()
@UseGuards(SessionGuard, GlobalRoleGuard)
@GlobalAccess('SUPER_ADMIN')
@Controller('admin/routes')
export class RouteAdminController {
  constructor(
    private readonly routes: RouteStore,
    private readonly provider: OsrmProvider,
  ) {}
  @Get() async metrics() {
    const [stats] = await this.routes.db.query<
      Record<string, unknown>[]
    >(`SELECT count(*) FILTER(WHERE status='DONE')::int AS calculated,
        count(*) FILTER(WHERE status='FAILED')::int AS failed,count(*) FILTER(WHERE status='DONE' AND requested_version>0)::int AS recalculated,
        coalesce(sum(provider_calls),0)::int AS calls,coalesce(sum(cache_hits),0)::int AS hits,
        coalesce(avg(extract(epoch from ended_at-started_at)) FILTER(WHERE status='DONE'),0)::float8 AS "secondsAverage"
        FROM route_jobs`);
    const organizations = await this.routes.db
      .query(`SELECT o.id,o.name,u.total,p.starts_at AS "periodStart"
      FROM usage_counters u JOIN usage_periods p ON p.id=u.period_id JOIN organizations o ON o.id=u.organization_id
      WHERE u.code='ROUTES_MONTH' AND p.starts_at<=now() AND p.ends_at>now() ORDER BY u.total DESC LIMIT 100`);
    return {
      ...stats,
      organizations,
      provider: this.provider.name,
      configured: this.provider.available,
      candidateLimit: routeCapacity(),
      includedRecalculations: includedRecalculations(),
    };
  }
}
