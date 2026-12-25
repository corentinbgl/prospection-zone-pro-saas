import { Transform, Type, type TransformFnParams } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import type { TicketStatus } from '@prospection/shared';

function trimmed({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class TicketQuery {
  @IsOptional()
  @IsIn(['OPEN', 'ANSWERED', 'CLOSED'])
  declare status?: TicketStatus;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
}

export class MessageInput {
  @Transform(trimmed)
  @IsString()
  @Length(1, 4000)
  declare body: string;
}

export class CreateTicket extends MessageInput {
  @Transform(trimmed)
  @IsString()
  @Length(1, 140)
  declare subject: string;
}

export class Reply extends MessageInput {
  @IsInt()
  @Min(1)
  declare version: number;
}

export class ChangeStatus {
  @IsInt()
  @Min(1)
  declare version: number;

  @IsIn(['OPEN', 'CLOSED'])
  declare status: 'OPEN' | 'CLOSED';
}
