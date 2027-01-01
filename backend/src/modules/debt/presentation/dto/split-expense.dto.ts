import { PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CreateTransactionDto } from '../../../accounting/presentation/dto/create-transaction.dto';
import { UpdateTransactionDto } from '../../../accounting/presentation/dto/update-transaction.dto';
import { trimmed } from './issue-debt.dto';

const MAX_PARTICIPANTS = 50;

export class SplitTransactionDto extends PickType(CreateTransactionDto, [
  'accountId',
  'categoryId',
  'amount',
  'currency',
  'date',
  'description',
  'secondPart',
] as const) {
  @IsUUID()
  id: string;
}

export class ParticipantDto {
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  personName: string;

  @IsNumber()
  @IsPositive()
  @Max(1_000_000_000_000)
  amount: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  name?: string | null;
}

export class SplitExpenseDto {
  @ValidateNested()
  @Type(() => SplitTransactionDto)
  @IsNotEmpty()
  transaction: SplitTransactionDto;

  @IsArray()
  @ArrayMaxSize(MAX_PARTICIPANTS)
  @ValidateNested({ each: true })
  @Type(() => ParticipantDto)
  participants: ParticipantDto[];
}

export class ChangeSplitTransactionDto extends PickType(UpdateTransactionDto, [
  'accountId',
  'categoryId',
  'amount',
  'currency',
  'description',
  'date',
  'secondPart',
] as const) {
  @IsOptional()
  @IsIn(['income', 'expense'])
  type?: 'income' | 'expense';
}

export class AddParticipantDto extends ParticipantDto {
  @IsUUID()
  id: string;
}

export class UpdateParticipantDto {
  @IsUUID()
  debtId: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  personName?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(1_000_000_000_000)
  amount?: number;
}

export class ChangeSplitDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => ChangeSplitTransactionDto)
  transaction?: ChangeSplitTransactionDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PARTICIPANTS)
  @ValidateNested({ each: true })
  @Type(() => AddParticipantDto)
  add?: AddParticipantDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PARTICIPANTS)
  @ValidateNested({ each: true })
  @Type(() => UpdateParticipantDto)
  update?: UpdateParticipantDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PARTICIPANTS)
  @IsUUID(undefined, { each: true })
  remove?: string[];
}
