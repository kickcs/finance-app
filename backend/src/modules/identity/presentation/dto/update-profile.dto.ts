import {
  IsString,
  IsOptional,
  Matches,
  IsBoolean,
  IsUUID,
  IsArray,
  IsObject,
  IsInt,
  IsIn,
  IsNumber,
  IsTimeZone,
  Min,
  Max,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { WidgetId } from '../../domain/entities/profile.entity';

const MAX_CAFE_SPLIT_THRESHOLD = 1_000_000_000_000;

/** Полное имя зоны. «IST» или «+05:00» Intl и Postgres понимают по-разному, а поясом пользуются оба. */
const TIMEZONE_NAME =
  /^(UTC|(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Etc|Europe|Indian|Pacific)\/.+)$/;

class DashboardSettingsDto {
  @IsArray()
  @IsString({ each: true })
  widgetOrder: WidgetId[];

  @IsArray()
  @IsString({ each: true })
  hiddenWidgets: WidgetId[];

  @IsArray()
  @IsString({ each: true })
  hiddenAccountIds: string[];

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(MAX_CAFE_SPLIT_THRESHOLD)
  cafeSplitThreshold?: number | null;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsIn(['ru', 'en'])
  language?: string;

  @IsOptional()
  @IsBoolean()
  hasCompletedOnboarding?: boolean;

  @IsOptional()
  @IsUUID()
  defaultAccountId?: string | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DashboardSettingsDto)
  dashboardSettings?: DashboardSettingsDto | null;

  @IsOptional()
  @IsBoolean()
  quickActionsHidden?: boolean;

  @IsOptional()
  @IsBoolean()
  quickActionsHintDismissed?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  financialMonthStartDay?: number;

  // Не `IsOptional`: он пропустил бы null, а пояс есть у каждого профиля.
  @ValidateIf((dto: UpdateProfileDto) => dto.timezone !== undefined)
  @IsTimeZone()
  @Matches(TIMEZONE_NAME, { message: 'timezone must be a full IANA name like Asia/Tashkent' })
  timezone?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  notificationHour?: number;

  /** Только цифры: форматирование — дело клиента, здесь хранится голый номер. `null` очищает карту. */
  @IsOptional()
  @IsString()
  @Matches(/^\d{12,19}$/, { message: 'paymentCardNumber must contain between 12 and 19 digits' })
  paymentCardNumber?: string | null;
}
