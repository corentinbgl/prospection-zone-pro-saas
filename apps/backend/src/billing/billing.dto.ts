import type { BillingFeature, BillingInterval, PlanCode, QuotaCode } from '@prospection/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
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
import { featureCodes, planCodes, quotas } from './modules.js';
export class LaunchModulesDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsIn(featureCodes, { each: true })
  declare features: BillingFeature[];
}

export class OfferChoice {
  @ApiProperty({ enum: planCodes }) @IsIn(planCodes) declare code: PlanCode;
  @ApiProperty({ enum: ['MONTH', 'YEAR'] })
  @IsIn(['MONTH', 'YEAR'])
  declare interval: BillingInterval;
}
export class CheckoutChoice extends OfferChoice {
  @ApiPropertyOptional() @IsOptional() @Matches(/^[A-Z0-9-]{2,40}$/) declare promotion?: string;
}
export class ConfirmChange {
  @ApiProperty() @IsUUID('4') declare quoteId: string;
}
export class CancelChange {
  @ApiProperty() @IsBoolean() declare cancel: boolean;
}
export class AdminQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) declare q?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(planCodes) declare plan?: PlanCode;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(24) declare status?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page = 1;
}
export class Reason {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(500) declare reason: string;
}
export class AccountChange extends Reason {
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] }) @IsIn(['ACTIVE', 'INACTIVE']) declare status:
    'ACTIVE' | 'INACTIVE';
}
export class GrantOffer extends Reason {
  @ApiProperty() @IsUUID('4') declare organizationId: string;
  @ApiProperty({ enum: ['STARTER', 'PRO', 'BUSINESS'] })
  @IsIn(['STARTER', 'PRO', 'BUSINESS'])
  declare code: Exclude<PlanCode, 'DECOUVERTE'>;
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) declare startsAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) declare endsAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() declare indefinite?: boolean;
}
export class GrantCredit extends Reason {
  @ApiProperty() @IsUUID('4') declare organizationId: string;
  @ApiProperty({ enum: quotas }) @IsIn(quotas) declare code: QuotaCode;
  @ApiProperty() @IsInt() @Min(1) @Max(100000) declare amount: number;
  @ApiProperty() @IsDateString({ strict: true }) declare endsAt: string;
}
class LimitValue {
  @ApiProperty({ enum: quotas }) @IsIn(quotas) declare code: QuotaCode;
  @ApiProperty() @IsInt() @Min(0) @Max(1000000) declare amount: number;
}
export class PublishVersion extends Reason {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) declare name: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(500) declare description: string;
  @ApiProperty() @IsBoolean() declare active: boolean;
  @ApiProperty() @IsBoolean() declare public: boolean;
  @ApiProperty() @IsInt() @Min(0) @Max(1000) declare order: number;
  @ApiProperty() @IsInt() @Min(0) @Max(10000000) declare monthly: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(10000000) declare yearly?: number;
  @ApiProperty({ enum: featureCodes, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(featureCodes, { each: true })
  declare features: BillingFeature[];
  @ApiProperty({ type: [LimitValue] })
  @IsArray()
  @ArrayMaxSize(quotas.length)
  @ArrayUnique((item: LimitValue) => item?.code)
  @Type(() => LimitValue)
  @ValidateNested({ each: true })
  declare limits: LimitValue[];
}
export class PromotionDraft extends Reason {
  @ApiProperty() @Matches(/^[A-Z0-9-]{2,40}$/) declare code: string;
  @ApiProperty({ enum: planCodes }) @IsIn(planCodes) declare plan: PlanCode;
  @ApiProperty() @IsInt() @Min(1) @Max(10000000) declare discount: number;
  @ApiProperty() @IsInt() @Min(1) @Max(24) declare months: number;
  @ApiProperty() @IsInt() @Min(1) @Max(10000) declare maxUses: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) declare expiresAt?: string;
}
export class PromotionChange extends Reason {
  @ApiProperty() @IsBoolean() declare active: boolean;
}
