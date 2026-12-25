import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { routeVisitLabels, type RouteVisitOutcome } from '@prospection/shared';
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export class RouteAddressDto {
  @IsString() @Length(3, 300) declare label: string;
  @IsNumber() @Min(-90) @Max(90) declare lat: number;
  @IsNumber() @Min(-180) @Max(180) declare lon: number;
}
export class RouteDayDto {
  @IsDefined() @ValidateNested() @Type(() => RouteAddressDto) declare start: RouteAddressDto;
  @IsOptional() @ValidateNested() @Type(() => RouteAddressDto) declare end?: RouteAddressDto;
  @IsBoolean() declare returns: boolean;
  @Matches(clock) declare startTime: string;
  @Matches(clock) declare endTime: string;
  @IsInt() @Min(5) @Max(180) declare visitMinutes: number;
  @Matches(clock) declare breakStart: string;
  @Matches(clock) declare breakLatest: string;
  @IsInt() @Min(0) @Max(180) declare breakMinutes: number;
  @IsInt() @Min(0) @Max(60) declare marginMinutes: number;
  @IsIn(['Europe/Paris']) declare timezone: string;
}
class OverrideDto {
  @IsUUID('4') declare id: string;
  @IsOptional() @ValidateNested() @Type(() => RouteAddressDto) declare address?: RouteAddressDto;
  @IsOptional() @IsInt() @Min(5) @Max(180) declare minutes?: number;
  @IsOptional() @IsBoolean() declare locked?: boolean;
}
export class RouteInputDto extends RouteDayDto {
  @IsString() @Length(2, 120) declare name: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) declare date: string;
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(12)
  @IsUUID('4', { each: true })
  declare listIds: string[];
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  declare prospectIds: string[];
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(45)
  @IsUUID('4', { each: true })
  declare appointmentIds: string[];
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(250)
  @IsUUID('4', { each: true })
  declare exclusions: string[];
  @IsArray()
  @ArrayMaxSize(45)
  @ValidateNested({ each: true })
  @Type(() => OverrideDto)
  declare overrides: OverrideDto[];
  @IsInt() @Min(1) @Max(45) declare maxVisits: number;
  @IsBoolean() declare avoidTolls: boolean;
}
export class RouteCalculateDto {
  @IsUUID('4') declare requestId: string;
  @IsBoolean() declare allowCredit: boolean;
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(48)
  @IsUUID('4', { each: true })
  declare order?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(720) declare delayMinutes?: number;
  @IsOptional() @ValidateNested() @Type(() => RouteAddressDto) declare resumeFrom?: RouteAddressDto;
}
export class RouteActionDto {
  @IsIn([
    'start',
    'pause',
    'resume',
    'finish',
    'archive',
    'cancel',
    'duplicate',
    'cancel-calculation',
  ])
  declare action: string;
}
export class RouteResultDto {
  @IsIn(Object.keys(routeVisitLabels)) declare outcome: RouteVisitOutcome;
  @IsOptional() @IsString() @Length(0, 4000) declare note?: string;
  @IsOptional() @IsBoolean() declare confirmOpposition?: boolean;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) declare reminderAt?: string;
}
export class RouteAddressQuery {
  @IsString() @Length(4, 300) declare q: string;
}
export class RouteLinkDto {
  @IsIn(['appointment', 'opportunity']) declare kind: 'appointment' | 'opportunity';
  @IsUUID('4') declare id: string;
}
export class RouteDateQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) declare date: string;
}
