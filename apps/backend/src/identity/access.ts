import {
  BadRequestException,
  createParamDecorator,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { GlobalRole, OrganizationRole, OrganizationSummary } from '@prospection/shared';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { OrganizationsService } from './organizations.service.js';
import { AuthConfig } from './security.js';
import { SessionService, type SessionContext } from './session.service.js';

type IdentityRequest = Request & { auth?: SessionContext; organization?: OrganizationSummary };
export const GlobalAccess = Reflector.createDecorator<GlobalRole>();
export const OrganizationRoles = Reflector.createDecorator<readonly OrganizationRole[]>();

function authenticated(request: IdentityRequest): SessionContext {
  if (!request.auth) throw new UnauthorizedException('Connexion requise.');
  return request.auth;
}

export const CurrentSession = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  authenticated(context.switchToHttp().getRequest<IdentityRequest>()),
);

export const CurrentOrganization = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<IdentityRequest>().organization,
);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly config: AuthConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<IdentityRequest>();
    request.auth = await this.sessions.read(this.config.readSession(request));
    return true;
  }
}

@Injectable()
export class GlobalRoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const role = this.reflector.getAllAndOverride(GlobalAccess, [
      context.getHandler(),
      context.getClass(),
    ]);
    const { user } = authenticated(context.switchToHttp().getRequest<IdentityRequest>());
    if (!role || user.globalRole !== role)
      throw new ForbiddenException('Accès administrateur requis.');
    return true;
  }
}

@Injectable()
export class OrganizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly organizations: OrganizationsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<IdentityRequest>();
    const id = request.params.id;
    if (typeof id !== 'string' || !isUUID(id, '4'))
      throw new BadRequestException('Identifiant d’organisation invalide.');
    const roles = this.reflector.getAllAndOverride(OrganizationRoles, [
      context.getHandler(),
      context.getClass(),
    ]);
    request.organization = await this.organizations.get(authenticated(request).user.id, id, roles);
    return true;
  }
}
