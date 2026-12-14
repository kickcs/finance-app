import { applyDecorators } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

// Декораторы, а не базовый класс: `CloseAllDebtsDto` уже наследует предпросмотр, где из трёх полей только признак.

/** Отработка: долг гасится работой, деньги по счетам не двигаются. */
export const IsSettleWithWork = () => applyDecorators(IsOptional(), IsBoolean());

/** Что отработано — короткая заметка в описание отметки. */
export const IsWorkNote = () => applyDecorators(IsOptional(), IsString(), MaxLength(200));

/** Категория работы: с ней отработка попадает в аналитику тратой/доходом. */
export const IsWorkCategoryId = () => applyDecorators(IsOptional(), IsString());
