import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiProperty,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type {
  ActiveSession,
  AuthState,
  OrganizationSummary,
  UserProfile,
} from '@prospection/shared';

class ApiError {
  @ApiProperty({ example: 400 }) declare statusCode: number;
  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  declare message: string | string[];
  @ApiProperty({ example: 'Bad Request' }) declare error: string;
}

export function ApiMutation(limited = false) {
  return applyDecorators(
    ApiHeader({
      name: 'X-XSRF-TOKEN',
      required: true,
      description: 'Valeur du cookie XSRF-TOKEN avec l’origine configurée.',
    }),
    ApiBadRequestResponse({
      type: ApiError,
      description: 'Données invalides ou lien inutilisable.',
    }),
    ApiForbiddenResponse({
      type: ApiError,
      description: 'Origine, jeton CSRF ou permission refusée.',
    }),
    ...(limited
      ? [ApiTooManyRequestsResponse({ type: ApiError, description: 'Trop de tentatives.' })]
      : []),
  );
}

export function ApiPrivate() {
  return applyDecorators(
    ApiCookieAuth('session'),
    ApiUnauthorizedResponse({
      type: ApiError,
      description: 'Connexion ou session valide requise.',
    }),
  );
}

export function ApiMissing() {
  return ApiNotFoundResponse({
    type: ApiError,
    description: 'Ressource inexistante ou inaccessible.',
  });
}

export class ProfileResponse implements UserProfile {
  @ApiProperty({ format: 'uuid' }) declare id: string;
  @ApiProperty({ format: 'email' }) declare email: string;
  @ApiProperty() declare firstName: string;
  @ApiProperty() declare lastName: string;
  @ApiProperty({ type: String, nullable: true }) declare phone: string | null;
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] }) declare status: UserProfile['status'];
  @ApiProperty({ enum: ['USER', 'SUPER_ADMIN'] }) declare globalRole: UserProfile['globalRole'];
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) declare emailVerifiedAt:
    string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) declare lastLoginAt:
    string | null;
  @ApiProperty({ format: 'date-time' }) declare createdAt: string;
  @ApiProperty({ format: 'date-time' }) declare updatedAt: string;
}

export class OrganizationResponse implements OrganizationSummary {
  @ApiProperty({ format: 'uuid' }) declare id: string;
  @ApiProperty() declare name: string;
  @ApiProperty() declare slug: string;
  @ApiProperty({ type: String, nullable: true }) declare siret: string | null;
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] }) declare status: OrganizationSummary['status'];
  @ApiProperty({ enum: ['OWNER', 'MANAGER', 'SALES', 'VIEWER'] })
  declare role: OrganizationSummary['role'];
}

export class AuthResponse implements AuthState {
  @ApiProperty({ type: ProfileResponse }) declare user: UserProfile;
  @ApiProperty({ type: OrganizationResponse, nullable: true })
  declare activeOrganization: OrganizationSummary | null;
}

export class SessionResponse implements ActiveSession {
  @ApiProperty({ format: 'uuid' }) declare id: string;
  @ApiProperty({ format: 'date-time' }) declare createdAt: string;
  @ApiProperty({ format: 'date-time' }) declare expiresAt: string;
  @ApiProperty({ format: 'date-time' }) declare lastUsedAt: string;
  @ApiProperty() declare current: boolean;
}
