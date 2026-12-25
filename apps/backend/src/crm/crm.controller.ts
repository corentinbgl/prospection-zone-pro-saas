import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { CurrentSession, SessionGuard } from '../identity/access.js';
import { ApiPrivate, ApiMutation } from '../identity/api-models.js';
import type { SessionContext } from '../identity/session.service.js';
import { Calendar } from './calendar.service.js';
import { Prospects } from './prospects.service.js';
import { Phoning } from './phoning.service.js';
import { CrmOverview } from './dashboard.service.js';
import { CrmImports } from './imports.service.js';
import { ImportJobs } from './import-jobs.service.js';
import { CrmExports } from './exports.service.js';
import { CrmStore } from './crm-store.js';
import { prospectLabels, pipeline, callLabels, opportunityLabels } from './crm-rules.js';
import {
  AppointmentDto,
  BatchDto,
  CallDto,
  ContactDto,
  CrmExportDto,
  ImportCommitDto,
  ImportAnalyzeDto,
  ImportCorrectionDto,
  ImportDismissDto,
  ImportFileDto,
  ImportResolveDto,
  ImportStartDto,
  ListDto,
  NoteDto,
  OpportunityDto,
  PageDto,
  ProspectDto,
  RangeDto,
  ReasonDto,
  ReminderDto,
  SearchAddDto,
  SessionActionDto,
  SessionDto,
  SessionPhoneDto,
  SiretDto,
  SuppressionDto,
} from './crm.dto.js';
class ListQuery {
  @IsOptional() @IsString() @MaxLength(100) declare q?: string;
}
const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('CRM')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('crm')
export class CrmController {
  constructor(
    private readonly store: CrmStore,
    private readonly prospects: Prospects,
    private readonly calendar: Calendar,
    private readonly phoning: Phoning,
    private readonly overview: CrmOverview,
    private readonly imports: CrmImports,
    private readonly importJobs: ImportJobs,
    private readonly exports: CrmExports,
  ) {}
  @Get('references')
  async references(@CurrentSession() session: SessionContext) {
    await this.store.authorize(session, 'read');
    return {
      prospectLabels,
      pipeline,
      callLabels,
      opportunityLabels,
      appointmentMinutes: this.calendar.defaultMinutes,
    };
  }

  @Get('responsibles')
  async responsibles(@CurrentSession() session: SessionContext) {
    const actor = await this.store.authorize(session);
    return this.store.database.query<{ id: string; name: string }[]>(
      `SELECT u.id,concat_ws(' ',u.first_name,u.last_name) AS name
     FROM users u JOIN organization_members m ON m.user_id=u.id WHERE m.organization_id=$1 AND m.status='ACTIVE' AND m.role<>'VIEWER'
     AND ($2<>'SALES' OR u.id=$3) ORDER BY name,u.id LIMIT 200`,
      [actor.org, actor.role, actor.user],
    );
  }

  @Get('prospects')
  async listProspects(@CurrentSession() session: SessionContext, @Query() input: PageDto) {
    const actor = await this.store.authorize(session, 'read');
    return this.prospects.page(actor, input);
  }

  @Post('presence')
  @ApiMutation()
  async presence(@CurrentSession() session: SessionContext, @Body() input: SiretDto) {
    const actor = await this.store.authorize(session, 'read');
    return this.prospects.searchFlags(actor, input.sirets ?? []);
  }

  @Post('search/:job')
  @ApiMutation()
  async addSearch(
    @CurrentSession() session: SessionContext,
    @Param('job', uuid) job: string,
    @Body() input: SearchAddDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.addSearch(actor, job, input);
  }

  @Get('prospects/:id')
  async prospect(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    const actor = await this.store.authorize(session, 'read');
    const [detail, appointments, reminders, opportunities, calls] = await Promise.all([
      this.prospects.detail(actor, id),
      this.calendar.appointments(actor, undefined, id),
      this.calendar.reminders(actor, id),
      this.calendar.opportunities(actor, id),
      this.phoning.history(actor, id),
    ]);
    return { ...detail, appointments, reminders, opportunities, calls };
  }

  @Patch('prospects/:id')
  @ApiMutation()
  async update(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ProspectDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.update(actor, id, input);
  }

  @Post('prospects/batch')
  @ApiMutation()
  async batch(@CurrentSession() session: SessionContext, @Body() input: BatchDto) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.batch(actor, input);
  }

  @Post('prospects/:id/erase')
  @ApiMutation()
  async erase(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ReasonDto,
  ) {
    const actor = await this.store.authorize(session, 'manage');
    return this.prospects.erase(actor, id, input.reason);
  }

  @Get('lists')
  async lists(@CurrentSession() session: SessionContext, @Query() input: ListQuery) {
    const actor = await this.store.authorize(session, 'read');
    return this.prospects.lists(actor, input.q);
  }

  @Post('lists')
  @ApiMutation()
  async createList(@CurrentSession() session: SessionContext, @Body() input: ListDto) {
    const actor = await this.store.authorize(session, 'manage');
    return this.prospects.saveList(actor, input);
  }

  @Patch('lists/:id')
  @ApiMutation()
  async editList(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ListDto,
  ) {
    const actor = await this.store.authorize(session, 'manage');
    return this.prospects.saveList(actor, input, id);
  }

  @Delete('lists/:id')
  @ApiMutation()
  async removeList(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    const actor = await this.store.authorize(session, 'manage');
    return this.prospects.deleteList(actor, id);
  }

  @Post('prospects/:id/contacts')
  @ApiMutation()
  async createContact(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ContactDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.contact(actor, id, input);
  }

  @Patch('prospects/:id/contacts/:child')
  @ApiMutation()
  async editContact(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
    @Body() input: ContactDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.contact(actor, id, input, child);
  }

  @Post('prospects/:id/notes')
  @ApiMutation()
  async createNote(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: NoteDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.note(actor, id, input.content);
  }

  @Patch('prospects/:id/notes/:child')
  @ApiMutation()
  async editNote(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
    @Body() input: NoteDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.note(actor, id, input.content, child);
  }

  @Delete('prospects/:id/notes/:child')
  @ApiMutation()
  async removeNote(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.prospects.note(actor, id, null, child);
  }

  @Post('prospects/:id/suppression')
  @ApiMutation()
  async oppose(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: SuppressionDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.store.write(actor, async (tx) =>
      this.store.suppress(
        tx,
        actor,
        await this.store.prospect(tx, actor.org, id),
        input.channel,
        input.reason,
        input.contactId,
      ),
    );
  }

  @Post('prospects/:id/suppression/:child/correct')
  @ApiMutation()
  async correctOpposition(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
    @Body() input: ReasonDto,
  ) {
    const actor = await this.store.authorize(session, 'manage');
    return this.store.undoSuppression(actor, id, child, input.reason);
  }

  @Get('calendar')
  async events(@CurrentSession() session: SessionContext, @Query() input: RangeDto) {
    const actor = await this.store.authorize(session, 'read', 'CALENDAR');
    const [appointments, reminders] = await Promise.all([
      this.calendar.appointments(actor, input),
      this.calendar.reminders(actor, undefined, false, input),
    ]);
    return { appointments, reminders };
  }

  @Get('reminders')
  async reminders(@CurrentSession() session: SessionContext) {
    const actor = await this.store.authorize(session, 'read', 'CALENDAR');
    return this.calendar.reminders(actor);
  }

  @Post('tasks')
  @ApiMutation()
  async task(@CurrentSession() session: SessionContext, @Body() input: ReminderDto) {
    const actor = await this.store.authorize(session, 'write', 'CALENDAR');
    return this.calendar.reminder(actor, null, input);
  }

  @Patch('tasks/:child')
  @ApiMutation()
  async editTask(
    @CurrentSession() session: SessionContext,
    @Param('child', uuid) child: string,
    @Body() input: ReminderDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'CALENDAR');
    return this.calendar.reminder(actor, null, input, child);
  }

  @Get('phoning')
  async sessions(@CurrentSession() session: SessionContext) {
    const actor = await this.store.authorize(session, 'read', 'PHONING');
    return this.phoning.sessions(actor);
  }

  @Post('phoning/preview')
  @ApiMutation()
  async previewSession(@CurrentSession() session: SessionContext, @Body() input: SessionDto) {
    const actor = await this.store.authorize(session, 'write', 'PHONING');
    return this.phoning.preview(actor, input);
  }

  @Post('phoning')
  @ApiMutation()
  async startSession(@CurrentSession() session: SessionContext, @Body() input: SessionDto) {
    const actor = await this.store.authorize(session, 'write', 'PHONING');
    return this.phoning.start(actor, input);
  }

  @Get('phoning/:id')
  async session(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    const actor = await this.store.authorize(session, 'read', 'PHONING');
    return this.phoning.state(actor, id);
  }

  @Post('phoning/:id/state')
  @ApiMutation()
  async changeSession(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: SessionActionDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'PHONING');
    return this.phoning.change(actor, id, input);
  }

  @Post('phoning/:id/calls')
  @ApiMutation()
  async sessionCall(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: CallDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'PHONING');
    return this.phoning.log(actor, input, { session: id });
  }

  @Patch('phoning/:id/phone')
  @ApiMutation()
  async sessionPhone(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: SessionPhoneDto,
  ) {
    return this.phoning.phone(await this.store.authorize(session, 'write', 'PHONING'), id, input);
  }

  @Post('prospects/:id/calls')
  @ApiMutation()
  async directCall(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: CallDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'PHONING');
    return this.phoning.log(actor, input, { prospect: id });
  }

  @Get('dashboard')
  async dashboard(@CurrentSession() session: SessionContext) {
    const actor = await this.store.authorize(session, 'read');
    return this.overview.dashboard(actor);
  }

  @Get('notifications')
  async notifications(@CurrentSession() session: SessionContext) {
    const actor = await this.store.authorize(session, 'read');
    return this.overview.inbox(actor);
  }

  @Post('notifications/read')
  @ApiMutation()
  async markAll(@CurrentSession() session: SessionContext) {
    const actor = await this.store.authorize(session, 'write');
    return this.overview.read(actor);
  }

  @Post('notifications/:id/read')
  @ApiMutation()
  async markOne(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    const actor = await this.store.authorize(session, 'write');
    return this.overview.read(actor, id);
  }

  @Post('import/preview')
  @ApiMutation()
  async previewImport(@CurrentSession() session: SessionContext, @Body() input: ImportFileDto) {
    await this.store.authorize(session, 'manage', 'IMPORT');
    return this.imports.preview(input);
  }

  @Post('import/resolve')
  @ApiMutation()
  async resolveImport(@CurrentSession() session: SessionContext, @Body() input: ImportResolveDto) {
    const actor = await this.store.authorize(session, 'manage', 'IMPORT');
    return this.imports.resolve(actor, input);
  }

  @Post('import/commit')
  @ApiMutation()
  async commitImport(@CurrentSession() session: SessionContext, @Body() input: ImportCommitDto) {
    const actor = await this.store.authorize(session, 'manage', 'IMPORT');
    return this.imports.commit(actor, input);
  }

  @Post('import/analyze')
  @ApiMutation()
  async analyzeImport(@CurrentSession() session: SessionContext, @Body() input: ImportAnalyzeDto) {
    return this.importJobs.analyze(await this.store.authorize(session, 'manage', 'IMPORT'), input);
  }

  @Post('import/jobs')
  @ApiMutation()
  async startImport(@CurrentSession() session: SessionContext, @Body() input: ImportStartDto) {
    return this.importJobs.start(await this.store.authorize(session, 'manage', 'IMPORT'), input);
  }

  @Get('import/jobs/latest')
  async recentImport(@CurrentSession() session: SessionContext) {
    return this.importJobs.recent(await this.store.authorize(session, 'manage', 'IMPORT'));
  }

  @Get('import/jobs/:id')
  async importJob(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    return this.importJobs.detail(await this.store.authorize(session, 'manage', 'IMPORT'), id);
  }

  @Post('import/jobs/:id/correct')
  @ApiMutation()
  async correctImport(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ImportCorrectionDto,
  ) {
    return this.importJobs.correct(
      await this.store.authorize(session, 'manage', 'IMPORT'),
      id,
      input,
    );
  }

  @Post('import/jobs/:id/resume')
  @ApiMutation(true)
  async resumeImport(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    return this.importJobs.resume(await this.store.authorize(session, 'manage', 'IMPORT'), id);
  }

  @Post('import/jobs/:id/dismiss')
  @ApiMutation()
  async dismissImport(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ImportDismissDto,
  ) {
    return this.importJobs.dismiss(
      await this.store.authorize(session, 'manage', 'IMPORT'),
      id,
      input,
    );
  }

  @Post('export/:format')
  @ApiMutation()
  async download(
    @CurrentSession() session: SessionContext,
    @Param('format') format: string,
    @Body() input: CrmExportDto,
    @Res() response: Response,
  ) {
    const actor = await this.store.authorize(session, 'manage', 'EXPORT');
    await this.exports.export(actor, input, format, response);
  }

  @Post('prospects/:id/appointments')
  @ApiMutation()
  async createAppointment(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: AppointmentDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'CALENDAR');
    return this.calendar.appointment(actor, id, input);
  }

  @Patch('prospects/:id/appointments/:child')
  @ApiMutation()
  async editAppointment(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
    @Body() input: AppointmentDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'CALENDAR');
    return this.calendar.appointment(actor, id, input, child);
  }

  @Post('prospects/:id/reminders')
  @ApiMutation()
  async createReminder(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: ReminderDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'CALENDAR');
    return this.calendar.reminder(actor, id, input);
  }

  @Patch('prospects/:id/reminders/:child')
  @ApiMutation()
  async editReminder(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
    @Body() input: ReminderDto,
  ) {
    const actor = await this.store.authorize(session, 'write', 'CALENDAR');
    return this.calendar.reminder(actor, id, input, child);
  }

  @Post('prospects/:id/opportunities')
  @ApiMutation()
  async createOpportunity(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: OpportunityDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.calendar.opportunity(actor, id, input);
  }

  @Patch('prospects/:id/opportunities/:child')
  @ApiMutation()
  async editOpportunity(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Param('child', uuid) child: string,
    @Body() input: OpportunityDto,
  ) {
    const actor = await this.store.authorize(session, 'write');
    return this.calendar.opportunity(actor, id, input, child);
  }
}
