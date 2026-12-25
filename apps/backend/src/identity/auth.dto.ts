import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { normalizeEmail } from './security.js';

export const passwordMinLength = 15;
export const passwordMaxLength = 128;

function trimmed({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class EmailDto {
  @ApiProperty({ format: 'email', maxLength: 254 })
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  )
  @IsEmail({ allow_utf8_local_part: false })
  @Matches(/^[\x21-\x7E]+$/)
  @MaxLength(254)
  declare email: string;
}

export class LoginDto extends EmailDto {
  @ApiProperty({ format: 'password', minLength: 1, maxLength: passwordMaxLength })
  @IsString()
  @Length(1, passwordMaxLength)
  declare password: string;
}

export class RegisterDto extends EmailDto {
  @ApiProperty({ format: 'password', minLength: passwordMinLength, maxLength: passwordMaxLength })
  @IsString()
  @Length(passwordMinLength, passwordMaxLength)
  declare password: string;

  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  declare firstName: string;

  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  declare lastName: string;

  @ApiProperty({ minLength: 1, maxLength: 150 })
  @Transform(trimmed)
  @IsString()
  @Length(1, 150)
  declare organizationName: string;
}

export class TokenDto {
  @ApiProperty({ pattern: '^[A-Za-z0-9_-]{43}$' })
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  declare token: string;
}

export class ResetPasswordDto extends TokenDto {
  @ApiProperty({ format: 'password', minLength: passwordMinLength, maxLength: passwordMaxLength })
  @IsString()
  @Length(passwordMinLength, passwordMaxLength)
  declare password: string;
}

export class ChangePasswordDto {
  @ApiProperty({ format: 'password', minLength: 1, maxLength: passwordMaxLength })
  @IsString()
  @Length(1, passwordMaxLength)
  declare currentPassword: string;

  @ApiProperty({ format: 'password', minLength: passwordMinLength, maxLength: passwordMaxLength })
  @IsString()
  @Length(passwordMinLength, passwordMaxLength)
  declare password: string;
}

export class UpdateProfileDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 100 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  declare firstName?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 100 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  declare lastName?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 32 })
  @IsOptional()
  @Transform(trimmed)
  @Matches(/^(?=.*\d)[\d()+. -]{3,32}$/)
  declare phone?: string | null;
}

export class UpdateOrganizationDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 150 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimmed)
  @IsString()
  @Length(1, 150)
  declare name?: string;

  @ApiPropertyOptional({ type: String, nullable: true, pattern: '^[0-9]{14}$' })
  @IsOptional()
  @Transform(trimmed)
  @Matches(/^[0-9]{14}$/)
  declare siret?: string | null;
}

export class ActiveOrganizationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  declare organizationId: string;
}
