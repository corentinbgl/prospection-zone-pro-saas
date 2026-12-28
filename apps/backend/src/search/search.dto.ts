import type { GeoPoint, SearchCriteria, SearchMode, Workforce } from '@prospection/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const communeCodePattern = /^(?:\d{5}|2[AB]\d{3})$/;
export const departmentCodePattern = /^(?:\d{2,3}|2[AB])$/;
export const nafPattern = /^\d{2}\.\d{2}[A-Z]$/;
export const modes = ['company', 'communes', 'department', 'radius', 'polygon'];
export const workforceOptions: readonly { code: Workforce; label: string }[] = [
  { code: 'all', label: 'Tous les effectifs' },
  { code: '00', label: '0 salarié' },
  { code: '01', label: '1 à 2 salariés' },
  { code: '02', label: '3 à 5 salariés' },
  { code: '03', label: '6 à 9 salariés' },
  { code: '11', label: '10 à 19 salariés' },
  { code: '0-19', label: '0 à 19 salariés' },
  { code: '12', label: '20 à 49 salariés' },
  { code: '50+', label: '50 salariés et plus' },
  { code: 'unknown', label: 'Effectif inconnu' },
];

export class GeoPointDto implements GeoPoint {
  @ApiProperty() @IsNumber() @Min(-85) @Max(85) declare lat: number;
  @ApiProperty() @IsNumber() @Min(-180) @Max(180) declare lon: number;
}

export class SearchCriteriaDto implements SearchCriteria {
  @ApiProperty({ enum: modes }) @IsIn(modes) declare mode: SearchMode;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) declare query?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(communeCodePattern, { each: true })
  declare communes?: string[];
  @ApiPropertyOptional() @IsOptional() @Matches(departmentCodePattern) declare department?: string;
  @ApiPropertyOptional({ type: GeoPointDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoPointDto)
  declare center?: GeoPointDto;
  @ApiPropertyOptional({ minimum: 1, maximum: 50 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(50)
  declare radiusKm?: number;
  @ApiPropertyOptional({ type: [GeoPointDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => GeoPointDto)
  declare polygon?: GeoPointDto[];
  @ApiPropertyOptional() @IsOptional() @Matches(/^[A-U]$/) declare section?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(nafPattern, { each: true })
  declare naf?: string[];
  @ApiPropertyOptional({ enum: workforceOptions.map((option) => option.code) })
  @IsOptional()
  @IsIn(workforceOptions.map((option) => option.code))
  declare workforce?: Workforce;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}$/) declare legalForm?: string;
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  declare activeCompanies?: boolean;
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  declare openEstablishments?: boolean;
  @ApiPropertyOptional({ enum: ['all', 'headquarters', 'branches'] })
  @IsOptional()
  @IsIn(['all', 'headquarters', 'branches'])
  declare establishmentKind?: 'all' | 'headquarters' | 'branches';
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) declare companyFrom?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) declare companyTo?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  declare establishmentFrom?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  declare establishmentTo?: string;
}

export const sortKeys = ['name', 'date', 'distance', 'siret'];
export type ResultSort = 'name' | 'date' | 'distance' | 'siret';

export class ResultFilterDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) declare q?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  declare recent?: 'true' | 'false';
  @ApiPropertyOptional({ enum: sortKeys }) @IsOptional() @IsIn(sortKeys) declare sort?: ResultSort;
  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  declare direction?: 'asc' | 'desc';
}
export class ResultQueryDto extends ResultFilterDto {
  @ApiPropertyOptional()
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5000)
  declare page?: number;
  @ApiPropertyOptional()
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  declare pageSize?: number;
}
export class LookupDto {
  @ApiProperty() @IsString() @MaxLength(180) declare q: string;
}
export const exportColumns = [
  'siren',
  'tradeName',
  'establishmentName',
  'officerFirstNames',
  'officerLastNames',
  'officerRoles',
  'postcode',
  'communeCode',
  'department',
  'region',
  'activity',
  'naf',
  'companyActivity',
  'companyNaf',
  'createdOn',
  'establishmentCreatedOn',
  'workforce',
  'workforceYear',
  'companyWorkforce',
  'companyWorkforceYear',
  'legalForm',
  'status',
  'headquarters',
  'latitude',
  'longitude',
  'coordinateSource',
  'distance',
  'source',
  'updatedAt',
] as const;
export type ExportColumn = (typeof exportColumns)[number];
export class ExportDto extends ResultFilterDto {
  @ApiProperty({ enum: ['filtered', 'selected'] }) @IsIn(['filtered', 'selected']) declare scope:
    'filtered' | 'selected';
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @Matches(/^\d{14}$/, { each: true })
  declare sirets?: string[];
  @ApiPropertyOptional({ enum: exportColumns, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(exportColumns.length)
  @IsIn(exportColumns, { each: true })
  declare columns?: ExportColumn[];
}
