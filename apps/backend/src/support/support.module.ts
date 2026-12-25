import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentSession, GlobalAccess, GlobalRoleGuard, SessionGuard } from '../identity/access.js';
import { ApiMutation, ApiPrivate } from '../identity/api-models.js';
import { IdentityModule } from '../identity/identity.module.js';
import type { SessionContext } from '../identity/session.service.js';
import { ChangeStatus, CreateTicket, Reply, TicketQuery } from './support.dto.js';
import { SupportService } from './support.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Support')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('support/tickets')
class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  async list(@CurrentSession() session: SessionContext, @Query() query: TicketQuery) {
    return this.support.list(await this.support.customer(session), query);
  }

  @Get(':id')
  async get(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    return this.support.get(await this.support.customer(session), id);
  }

  @Post()
  @ApiMutation()
  async create(@CurrentSession() session: SessionContext, @Body() input: CreateTicket) {
    return this.support.create(await this.support.customer(session), input);
  }

  @Post(':id/messages')
  @ApiMutation()
  async reply(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: Reply,
  ) {
    return this.support.update(await this.support.customer(session), id, input);
  }

  @Patch(':id')
  @ApiMutation()
  async status(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ChangeStatus,
  ) {
    return this.support.update(await this.support.customer(session), id, input);
  }
}

@ApiTags('Administration du support')
@ApiPrivate()
@UseGuards(SessionGuard, GlobalRoleGuard)
@GlobalAccess('SUPER_ADMIN')
@Controller('admin/support/tickets')
class AdminSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@CurrentSession() session: SessionContext, @Query() query: TicketQuery) {
    return this.support.list({ userId: session.user.id, organizationId: null }, query);
  }

  @Get(':id')
  get(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    return this.support.get({ userId: session.user.id, organizationId: null }, id);
  }

  @Post(':id/messages')
  @ApiMutation()
  reply(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: Reply,
  ) {
    return this.support.update({ userId: session.user.id, organizationId: null }, id, input);
  }

  @Patch(':id')
  @ApiMutation()
  status(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ChangeStatus,
  ) {
    return this.support.update({ userId: session.user.id, organizationId: null }, id, input);
  }
}

@Module({
  imports: [IdentityModule],
  controllers: [SupportController, AdminSupportController],
  providers: [SupportService, GlobalRoleGuard],
})
export class SupportModule {}
