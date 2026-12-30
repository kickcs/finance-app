import { getServerMessageText, HttpError } from '@/shared/api/http';

/** `photo` — помог бы другой снимок; в остальных случаях фото ни при чём. */
export type OcrErrorReason = 'photo' | 'service' | 'offline';

export interface OcrError {
  reason: OcrErrorReason;
  message: string;
  advice: string;
  details: string;
}

/** Сервер не смог разобрать сам файл: формат, размер или то, что на снимке. */
const PHOTO_STATUSES = new Set([400, 413, 415, 422]);

const TEXTS: Record<OcrErrorReason, Pick<OcrError, 'message' | 'advice'>> = {
  photo: {
    message: 'Не получилось прочитать чек',
    advice: 'Снимите ближе или там, где светлее.',
  },
  service: {
    message: 'Распознавание временно недоступно',
    advice: 'Фото ни при чём. Впишите позиции вручную или попробуйте позже.',
  },
  offline: {
    message: 'Нет связи',
    advice: 'Проверьте интернет и попробуйте ещё раз.',
  },
};

function reasonOf(error: unknown): OcrErrorReason {
  if (error instanceof HttpError) return PHOTO_STATUSES.has(error.status) ? 'photo' : 'service';
  // fetch без ответа сервера падает с TypeError
  return error instanceof TypeError ? 'offline' : 'service';
}

function errorText(error: unknown): string {
  const serverText = error instanceof HttpError ? getServerMessageText(error.data) : undefined;
  return serverText ?? (error instanceof Error ? error.message : String(error));
}

export function describeOcrError(error: unknown, files: File[]): OcrError {
  const reason = reasonOf(error);
  const fileInfo = files.map((f) => `[${f.type || 'unknown'}, ${Math.round(f.size / 1024)}KB]`);
  return { reason, ...TEXTS[reason], details: [errorText(error), ...fileInfo].join(' ') };
}
