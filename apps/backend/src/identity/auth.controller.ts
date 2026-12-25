import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ActiveSession, AuthState } from '@prospection/shared';
import type { Request, Response } from 'express';
import { CurrentSession, SessionGuard } from './access.js';
import {
  ApiMissing,
  ApiMutation,
  ApiPrivate,
  AuthResponse,
  SessionResponse,
} from './api-models.js';
import {
  ActiveOrganizationDto,
  ChangePasswordDto,
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
} from './auth.dto.js';
import { AuthLimits } from './auth-limits.service.js';
import { AuthService } from './auth.service.js';
import { OrganizationsService } from './organizations.service.js';
import { AuthConfig } from './security.js';
import { SessionService, type SessionContext } from './session.service.js';

function address(request: Request): string {
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}

@ApiTags('Authentification')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AuthConfig,
    private readonly limits: AuthLimits,
    private readonly sessions: SessionService,
    private readonly organizations: OrganizationsService,
  ) {}

  @Get('csrf')
  @HttpCode(204)
  @ApiOperation({ summary: 'Initialiser le cookie de protection CSRF' })
  @ApiNoContentResponse({ description: 'Cookie CSRF envoyé.' })
  csrf(@Req() request: Request, @Res({ passthrough: true }) response: Response): void {
    this.config.issueCsrf(request, response);
  }

  @Post('register')
  @HttpCode(202)
  @ApiOperation({ summary: 'Inscrire un compte et créer son organisation' })
  @ApiAcceptedResponse({ description: 'Demande reçue, y compris si le compte existe.' })
  @ApiMutation(true)
  async register(@Body() dto: RegisterDto, @Req() request: Request): Promise<void> {
    await this.limits.check('register', address(request), dto.email);
    await this.auth.register(dto);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ouvrir une nouvelle session' })
  @ApiOkResponse({ type: AuthResponse })
  @ApiUnauthorizedResponse({ description: 'Identifiants invalides ou adresse à vérifier.' })
  @ApiMutation(true)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthState> {
    await this.limits.check('login', address(request), dto.email);
    const secret = await this.auth.login(dto, this.config.readSession(request));
    const state = await this.organizations.context(await this.sessions.read(secret));
    this.config.writeSession(response, secret);
    return state;
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: 'Révoquer la session courante et effacer le cookie' })
  @ApiNoContentResponse()
  @ApiMissing()
  @ApiPrivate()
  @ApiMutation()
  async logout(
    @CurrentSession() context: SessionContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.revoke(context, context.session.id);
    this.config.clearSession(response);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: 'Obtenir le profil et l’organisation active' })
  @ApiOkResponse({ type: AuthResponse })
  @ApiPrivate()
  me(@CurrentSession() context: SessionContext): Promise<AuthState> {
    return this.organizations.context(context);
  }

  @Post('verify-email')
  @HttpCode(204)
  @ApiOperation({ summary: 'Vérifier une adresse email avec un lien à usage unique' })
  @ApiNoContentResponse()
  @ApiMutation()
  verifyEmail(@Body() dto: TokenDto): Promise<void> {
    return this.auth.verifyEmail(dto.token);
  }

  @Post('resend-verification')
  @HttpCode(202)
  @ApiOperation({ summary: 'Demander un nouveau lien de vérification' })
  @ApiAcceptedResponse({ description: 'Demande reçue.' })
  @ApiMutation(true)
  async resend(@Body() dto: EmailDto, @Req() request: Request): Promise<void> {
    await this.limits.check('resend', address(request), dto.email);
    await this.auth.requestToken(dto.email, 'VERIFY_EMAIL');
  }

  @Post('forgot-password')
  @HttpCode(202)
  @ApiOperation({ summary: 'Demander un lien de réinitialisation' })
  @ApiAcceptedResponse({ description: 'Demande reçue.' })
  @ApiMutation(true)
  async forgot(@Body() dto: EmailDto, @Req() request: Request): Promise<void> {
    await this.limits.check('forgot', address(request), dto.email);
    await this.auth.requestToken(dto.email, 'RESET_PASSWORD');
  }

  @Post('reset-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Réinitialiser le mot de passe et révoquer les sessions' })
  @ApiNoContentResponse()
  @ApiMutation()
  reset(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.auth.resetPassword(dto);
  }

  @Post('change-password')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: 'Modifier le mot de passe et renouveler la session courante' })
  @ApiNoContentResponse()
  @ApiMutation(true)
  @ApiPrivate()
  async change(
    @Body() dto: ChangePasswordDto,
    @CurrentSession() context: SessionContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.limits.check('change', address(request), context.user.id);
    this.config.writeSession(response, await this.auth.changePassword(context, dto));
  }

  @Get('sessions')
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: 'Lister les sessions actives du compte' })
  @ApiOkResponse({ type: [SessionResponse] })
  @ApiPrivate()
  listSessions(@CurrentSession() context: SessionContext): Promise<ActiveSession[]> {
    return this.sessions.list(context);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: 'Révoquer une session de son propre compte' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse()
  @ApiMutation()
  @ApiPrivate()
  @ApiMissing()
  async revoke(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentSession() context: SessionContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.revoke(context, id);
    if (context.session.id === id) this.config.clearSession(response);
  }

  @Patch('active-organization')
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: 'Sélectionner une organisation dont on est membre actif' })
  @ApiOkResponse({ type: AuthResponse })
  @ApiMutation()
  @ApiPrivate()
  @ApiMissing()
  select(
    @CurrentSession() context: SessionContext,
    @Body() dto: ActiveOrganizationDto,
  ): Promise<AuthState> {
    return this.organizations.select(context, dto.organizationId);
  }
}
