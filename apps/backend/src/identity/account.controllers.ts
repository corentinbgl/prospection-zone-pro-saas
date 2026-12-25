import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { OrganizationSummary, UserProfile } from '@prospection/shared';
import {
  CurrentOrganization,
  CurrentSession,
  GlobalAccess,
  GlobalRoleGuard,
  OrganizationGuard,
  OrganizationRoles,
  SessionGuard,
} from './access.js';
import {
  ApiMissing,
  ApiMutation,
  ApiPrivate,
  OrganizationResponse,
  ProfileResponse,
} from './api-models.js';
import { UpdateOrganizationDto, UpdateProfileDto } from './auth.dto.js';
import { OrganizationsService } from './organizations.service.js';
import { ProfileService } from './profile.service.js';
import { publicProfile, type SessionContext } from './session.service.js';

@ApiTags('Profil')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly profiles: ProfileService) {}

  @Get('me')
  @ApiOperation({ summary: 'Consulter son profil' })
  @ApiOkResponse({ type: ProfileResponse })
  get(@CurrentSession() context: SessionContext): UserProfile {
    return publicProfile(context.user);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Modifier le prénom, le nom ou le téléphone de son profil' })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiMutation()
  update(
    @CurrentSession() context: SessionContext,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserProfile> {
    return this.profiles.update(context.user, dto);
  }
}

@ApiTags('Organisations')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @ApiOperation({ summary: 'Lister les organisations accessibles' })
  @ApiOkResponse({ type: [OrganizationResponse] })
  list(@CurrentSession() context: SessionContext): Promise<OrganizationSummary[]> {
    return this.organizations.list(context.user.id);
  }

  @Get(':id')
  @UseGuards(OrganizationGuard)
  @ApiOperation({ summary: 'Consulter une organisation dont on est membre actif' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizationResponse })
  @ApiBadRequestResponse({ description: 'Identifiant d’organisation invalide.' })
  @ApiMissing()
  get(@CurrentOrganization() organization: OrganizationSummary): OrganizationSummary {
    return organization;
  }

  @Patch(':id')
  @UseGuards(OrganizationGuard)
  @OrganizationRoles(['OWNER'])
  @ApiOperation({
    summary: 'Modifier le nom ou le SIRET de son organisation en tant que propriétaire',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizationResponse })
  @ApiMutation()
  @ApiMissing()
  update(
    @CurrentSession() context: SessionContext,
    @CurrentOrganization() organization: OrganizationSummary,
    @Body() dto: UpdateOrganizationDto,
  ): Promise<OrganizationSummary> {
    return this.organizations.update(context.user.id, organization.id, dto);
  }
}

@ApiTags('Super administration')
@ApiPrivate()
@GlobalAccess('SUPER_ADMIN')
@UseGuards(SessionGuard, GlobalRoleGuard)
@Controller('admin')
export class AdminController {
  @Get('access')
  @ApiOperation({ summary: 'Confirmer l’accès à la super administration' })
  @ApiOkResponse({
    schema: { type: 'object', properties: { role: { type: 'string', enum: ['SUPER_ADMIN'] } } },
  })
  @ApiForbiddenResponse({ description: 'Le rôle global SUPER_ADMIN est requis.' })
  access(): { role: 'SUPER_ADMIN' } {
    return { role: 'SUPER_ADMIN' };
  }
}
