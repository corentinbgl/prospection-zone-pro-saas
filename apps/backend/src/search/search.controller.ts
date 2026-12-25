import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentSession, SessionGuard } from '../identity/access.js';
import { ApiMutation, ApiPrivate } from '../identity/api-models.js';
import type { SessionContext } from '../identity/session.service.js';
import { GeographyService } from './geography/geography.service.js';
import { PublicDirectory } from './public-directory.js';
import { ExportDto, LookupDto, ResultQueryDto, SearchCriteriaDto } from './search.dto.js';
import { SearchExport } from './search-export.service.js';
import { SearchJobs } from './search-jobs.service.js';
import { SearchPolicy } from './search-policy.js';
import { SearchResults } from './search-results.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Recherche d’entreprises')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('search')
export class SearchController {
  constructor(
    private readonly policy: SearchPolicy,
    private readonly jobs: SearchJobs,
    private readonly results: SearchResults,
    private readonly geography: GeographyService,
    private readonly directory: PublicDirectory,
    private readonly exports: SearchExport,
  ) {}

  @Get('geography/communes')
  @ApiOperation({ summary: 'Rechercher des communes par nom, code INSEE ou code postal' })
  async communes(@CurrentSession() session: SessionContext, @Query() query: LookupDto) {
    await this.policy.authorize(session, 'read');
    return this.geography.communes(query.q);
  }

  @Get('geography/addresses')
  @ApiOperation({ summary: 'Rechercher un point de départ dans la BAN' })
  async addresses(@CurrentSession() session: SessionContext, @Query() query: LookupDto) {
    const { access } = await this.policy.authorize(session, 'read');
    this.policy.advanced(access);
    return this.geography.addresses(query.q);
  }

  @Get('references')
  @ApiOperation({ summary: 'Consulter les référentiels et la configuration cartographique' })
  async references(@CurrentSession() session: SessionContext) {
    await this.policy.authorize(session, 'read');
    return this.geography.references();
  }

  @Post('jobs')
  @ApiMutation()
  @ApiOperation({ summary: 'Planifier une recherche asynchrone' })
  @ApiCreatedResponse({
    description: 'Recherche planifiée et identifiant à utiliser pour suivre sa progression.',
  })
  async create(@CurrentSession() session: SessionContext, @Body() criteria: SearchCriteriaDto) {
    const { org, user } = await this.policy.authorize(session, 'search');
    return this.jobs.start(org, user, criteria);
  }

  @Get('jobs')
  @ApiOperation({ summary: 'Consulter les recherches de l’organisation active' })
  @ApiOkResponse({ description: 'Les 30 dernières recherches de l’organisation.' })
  async history(@CurrentSession() session: SessionContext) {
    const { org } = await this.policy.authorize(session, 'read');
    return this.jobs.history(org);
  }

  @Post('jobs/:id/refresh')
  @ApiMutation()
  @ApiOperation({ summary: 'Relancer une recherche avec des données fraîchement récupérées' })
  async refresh(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    const { org, user } = await this.policy.authorize(session, 'search');
    const previous = await this.jobs.get(org, id);
    return this.jobs.start(org, user, previous.criteria, true);
  }

  @Get('jobs/:id')
  @ApiOperation({ summary: 'Consulter la progression et les limites de couverture' })
  @ApiOkResponse({ description: 'État, compteurs, limites de couverture et critères persistés.' })
  async state(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    const { org } = await this.policy.authorize(session, 'read');
    return this.jobs.get(org, id);
  }

  @Get('jobs/:id/results')
  @ApiOperation({ summary: 'Consulter et filtrer les résultats paginés' })
  @ApiOkResponse({
    description:
      'Résultats diffusibles accompagnés du total filtré et des informations de pagination.',
  })
  async page(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Query() query: ResultQueryDto,
  ) {
    const { org, access } = await this.policy.authorize(session, 'read');
    if (query.recent === 'true') this.policy.advanced(access);
    await this.jobs.requireCriteria(org, (await this.jobs.get(org, id)).criteria);
    await this.policy.limitBrowse(org, access.plan.code === 'DECOUVERTE');
    return this.results.page(org, id, query);
  }

  @Post('jobs/:id/state/:action')
  @ApiMutation()
  @ApiOperation({ summary: 'Mettre en pause, annuler ou reprendre une recherche' })
  @ApiParam({ name: 'action', enum: ['pause', 'cancel', 'resume'] })
  async change(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('action') action: string,
  ) {
    const { org } = await this.policy.authorize(session, 'search');
    if (action !== 'pause' && action !== 'cancel' && action !== 'resume')
      throw new BadRequestException('Action inconnue.');
    if (action === 'resume')
      await this.jobs.requireCriteria(org, (await this.jobs.get(org, id)).criteria);
    return this.jobs.change(org, id, action);
  }

  @Get(['companies/:identifier', 'establishments/:identifier'])
  @ApiOperation({ summary: 'Consulter une entreprise ou un établissement public actualisé' })
  async detail(@CurrentSession() session: SessionContext, @Param('identifier') identifier: string) {
    const { org, user, access } = await this.policy.authorize(session, 'read');
    if (!/^(\d{9}|\d{14})$/.test(identifier))
      throw new BadRequestException('Identifiant invalide.');
    await this.policy.limitBrowse(org, access.plan.code === 'DECOUVERTE');
    const result = await this.directory.detail(identifier, org);
    if (!result)
      throw new NotFoundException(
        'Fiche indisponible. Relancez une recherche pour actualiser les données.',
      );
    await this.jobs.usage(org, user, 'ESTABLISHMENT_VIEWED');
    return result;
  }

  @Post('jobs/:id/export-quote')
  @ApiMutation()
  async exportQuote(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() filters: ExportDto,
  ) {
    const { org, access } = await this.policy.authorize(session, 'export');
    if (filters.columns?.length || filters.recent === 'true') this.policy.advanced(access);
    await this.jobs.requireCriteria(org, (await this.jobs.get(org, id)).criteria);
    return this.exports.quote(org, id, filters);
  }
  @Post('jobs/:id/exports/:format')
  @ApiMutation()
  @ApiOperation({ summary: 'Télécharger les résultats éligibles au format xlsx ou csv' })
  @ApiParam({ name: 'format', enum: ['xlsx', 'csv'] })
  @ApiProduces('text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async download(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('format') format: string,
    @Body() filters: ExportDto,
    @Res() response: Response,
  ) {
    const { org, user, access } = await this.policy.authorize(session, 'export');
    if (filters.columns?.length || filters.recent === 'true') this.policy.advanced(access);
    await this.jobs.requireCriteria(org, (await this.jobs.get(org, id)).criteria);
    await this.exports.stream(org, user, id, format, filters, response);
  }
}
