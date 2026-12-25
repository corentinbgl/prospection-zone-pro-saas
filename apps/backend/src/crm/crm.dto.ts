import type {
  AppointmentStatus,
  CallOutcome,
  Channel,
  OpportunityStatus,
  Priority,
  ProspectStatus,
  ReminderStatus,
} from '@prospection/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBase64,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ResultFilterDto } from '../search/search.dto.js';
import {
  statuses,
  editableStatuses,
  priorities,
  callOutcomes,
  opportunityStatuses,
  channels,
  phoningStatuses,
} from './crm-rules.js';

export class PageDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) declare pipeline?: 'true' | 'false';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) declare q?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(statuses) declare status?: ProspectStatus;
  @ApiPropertyOptional() @IsOptional() @IsIn(priorities) declare priority?: Priority;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare listId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) declare town?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(12) declare naf?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(12) declare workforce?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  declare addedFrom?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  declare lastFrom?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  declare nextUntil?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) declare hasContact?:
    'true' | 'false';
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) declare hasAppointment?:
    'true' | 'false';
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) declare hasReminder?:
    'true' | 'false';
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) declare archived?: 'true' | 'false';
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['name', 'added', 'last', 'next', 'priority'])
  declare sort?: 'name' | 'added' | 'last' | 'next' | 'priority';
  @ApiPropertyOptional() @IsOptional() @IsIn(['asc', 'desc']) declare direction?: 'asc' | 'desc';
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  declare page?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  declare size?: number;
}

export class ListDto {
  @ApiProperty() @IsString() @MaxLength(100) @MinLength(1) declare name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) declare description?:
    string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(/^#[\da-fA-F]{6}$/) declare color?: string | null;
}

export class ProspectDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(editableStatuses) declare status?: ProspectStatus;
  @ApiPropertyOptional() @IsOptional() @IsIn(priorities) declare priority?: Priority;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare assigneeId?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare nextAction?: string;
}

export class BatchDto {
  @ApiProperty()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  declare ids: string[];
  @ApiProperty() @IsIn(['STATUS', 'ADD', 'REMOVE', 'ARCHIVE']) declare action:
    'STATUS' | 'ADD' | 'REMOVE' | 'ARCHIVE';
  @ApiPropertyOptional() @IsOptional() @IsIn(editableStatuses) declare status?: ProspectStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare listId?: string | null;
}

export class SiretDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @Matches(/^\d{14}$/, { each: true })
  declare sirets?: string[];
}

export class ContactDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare firstName?:
    string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare lastName?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(140) declare jobTitle?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(/^[+\d][\d .()-]{5,39}$/) declare phone?:
    string | null;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(254) declare email?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare primary?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(140) declare source?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  declare verifiedOn?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['ACTIVE', 'WRONG_NUMBER', 'INACTIVE'])
  declare status?: 'ACTIVE' | 'WRONG_NUMBER' | 'INACTIVE';
}

export class NoteDto {
  @ApiProperty() @IsString() @MaxLength(8000) @MinLength(1) declare content: string;
}

export class SuppressionDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare contactId?: string | null;
  @ApiProperty() @IsIn(channels) declare channel: Channel;
  @ApiProperty() @IsString() @MaxLength(500) @MinLength(1) declare reason: string;
}

export class ReasonDto {
  @ApiProperty() @IsString() @MaxLength(500) @MinLength(1) declare reason: string;
}

export class AppointmentDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare contactId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare assigneeId?: string | null;
  @ApiProperty() @IsString() @MaxLength(140) @MinLength(1) declare title: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) declare description?:
    string | null;
  @ApiProperty()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare startsAt: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare endsAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['MEETING', 'VISIT']) declare type?:
    'MEETING' | 'VISIT';
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['SCHEDULED', 'DONE', 'NO_SHOW', 'CANCELLED'])
  declare status?: AppointmentStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) declare address?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) declare notes?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare acceptOverlap?: boolean;
}

export class ReminderDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare contactId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare assigneeId?: string | null;
  @ApiProperty() @IsString() @MaxLength(140) @MinLength(1) declare title: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) declare description?:
    string | null;
  @ApiProperty()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare dueAt: string;
  @ApiProperty() @IsIn(['PHONE', 'EMAIL', 'TASK']) declare kind: 'PHONE' | 'EMAIL' | 'TASK';
  @ApiPropertyOptional() @IsOptional() @IsIn(priorities) declare priority?: Priority;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['OPEN', 'DONE', 'CANCELLED'])
  declare status?: ReminderStatus;
}

export class OpportunityDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare assigneeId?: string | null;
  @ApiProperty() @IsString() @MaxLength(140) @MinLength(1) declare title: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(180) declare product?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2000000000)
  declare estimate?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2000000000)
  declare finalAmount?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  declare expectedOn?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  declare signedOn?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(opportunityStatuses)
  declare status?: OpportunityStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) declare lossReason?:
    string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) declare notes?: string | null;
}

export class RangeDto {
  @ApiProperty()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare from: string;
  @ApiProperty()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare to: string;
}

export class SessionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  declare listIds?: string[];
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  declare ids?: string[];
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(phoningStatuses, { each: true })
  declare statuses?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare includeWithoutPhone?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare restart?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare requestId?: string;
}

export class SessionActionDto {
  @ApiProperty() @IsIn(['PAUSE', 'RESUME', 'FINISH', 'SKIP', 'REVISIT']) declare action:
    'PAUSE' | 'RESUME' | 'FINISH' | 'SKIP' | 'REVISIT';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare itemId?: string | null;
}
export class SessionPhoneDto {
  @ApiProperty() @IsUUID('4') declare itemId: string;
  @ApiProperty() @Matches(/^[+\d][\d .()-]{5,39}$/) declare phone: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare contactId?: string;
}

export class CallDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare contactOnly?: boolean;
  @ApiProperty() @IsUUID('4') declare requestId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare contactId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare itemId?: string | null;
  @ApiProperty() @IsIn(callOutcomes) declare outcome: CallOutcome;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare noCall?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) declare note?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(43200)
  declare duration?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  declare nextDue?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(channels) declare channel?: Channel;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare confirmOpposition?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => AppointmentDto)
  declare appointment?: AppointmentDto;
}

export class CrmExportDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  declare ids?: string[];
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare listId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare advanced?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare notes?: boolean;
}

export class SearchAddDto extends ResultFilterDto {
  @ApiProperty() @IsIn(['filtered', 'selected']) declare scope: 'filtered' | 'selected';
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @Matches(/^\d{14}$/, { each: true })
  declare sirets?: string[];
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare listId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare listName?: string | null;
}

export class ImportFileDto {
  @ApiProperty() @IsString() @MaxLength(150) @MinLength(1) declare name: string;
  @ApiProperty() @IsBase64() @MaxLength(2800000) declare file: string;
}

export class ImportAnalyzeDto extends ImportFileDto {
  @ApiPropertyOptional() @IsOptional() @IsObject() declare mapping?: Record<string, unknown>;
}

export class ImportStartDto extends ImportAnalyzeDto {
  @ApiProperty() @IsUUID('4') declare requestId: string;
  @ApiProperty() @IsIn(['NEW', 'EXISTING', 'NONE']) declare destination:
    'NEW' | 'EXISTING' | 'NONE';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') declare listId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare listName?: string;
}

export class ImportCorrectionDto {
  @ApiProperty() @IsInt() @Min(2) @Max(5001) declare line: number;
  @ApiProperty() @Matches(/^\d{14}$/) declare siret: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) declare phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(254) declare email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare contact?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) declare note?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) declare status?: string;
}

export class ImportDismissDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @IsInt({ each: true })
  @Min(2, { each: true })
  @Max(5001, { each: true })
  declare lines?: number[];
}

export class ImportResolveDto {
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{14}$/) declare siret?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{9}$/) declare siren?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) declare name?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) declare address?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare town?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{5}$/) declare postcode?: string;
}

export class ImportRowDto {
  @ApiProperty() @Matches(/^\d{14}$/) declare siret: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare contact?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(/^[+\d][\d .()-]{5,39}$/) declare phone?:
    string | null;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(254) declare email?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) declare note?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(editableStatuses) declare status?: ProspectStatus;
}

export class ImportCommitDto {
  @ApiProperty()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ImportRowDto)
  declare rows: ImportRowDto[];
  @ApiProperty() @IsIn(['IGNORE', 'FILL', 'UPDATE']) declare mode: 'IGNORE' | 'FILL' | 'UPDATE';
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare confirmation?: boolean;
  @ApiProperty() @IsUUID('4') declare requestId: string;
}
