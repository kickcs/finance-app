import { computed, ref } from 'vue';
import { useEventListener } from '@vueuse/core';
import { ensureJpegDecodable, isAcceptableImage } from './imageFile';
import { MAX_RECEIPT_PHOTOS } from './usePhotoStep';

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_DIMENSION = 1536; // Good enough for OCR, keeps JPEG under ~2MB

const LIMIT_ERROR = `Максимум ${MAX_RECEIPT_PHOTOS} кадра одного чека`;

/** Через <img> и Canvas: такой путь работает и на iOS, и на Android. */
function toJpeg(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
        const scale = MAX_DIMENSION / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error('не получилось сжать фото'));
          resolve(new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.85,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('не получилось открыть фото'));
    };
    img.src = url;
  });
}

async function convertFrame(rawFile: File): Promise<File> {
  return toJpeg(await ensureJpegDecodable(rawFile));
}

function invalidReason(file: File): string | null {
  if (!isAcceptableImage(file)) return 'Неверный формат файла. Поддерживаются JPG, PNG, HEIC.';
  if (file.size > MAX_SIZE) return 'Файл слишком большой. Максимальный размер — 10 МБ.';
  return null;
}

function convertError(file: File, reason: unknown): string {
  const msg = reason instanceof Error ? reason.message : String(reason);
  return `Не получилось обработать кадр (${Math.round(file.size / 1024)} КБ): ${msg}`;
}

/** Приём кадров чека из камеры, галереи и буфера: проверка, конвертация, лимит. */
export function useReceiptFiles(options: {
  photosCount: () => number;
  /** Идёт распознавание или проявка — новые кадры не принимаем. */
  locked: () => boolean;
  onFile: (file: File) => void;
}) {
  const fileError = ref<string | null>(null);
  /** Сколько кадров ещё готовится: распознавать без них рано. */
  const convertingCount = ref(0);

  async function addFiles(rawFiles: File[]) {
    if (rawFiles.length === 0) return;
    fileError.value = null;

    // Свободные слоты считаем один раз: photosCount обновляет родитель, и внутри
    // цикла он ещё старый.
    const freeSlots = MAX_RECEIPT_PHOTOS - options.photosCount();
    if (freeSlots <= 0) {
      fileError.value = LIMIT_ERROR;
      return;
    }
    if (rawFiles.length > freeSlots) fileError.value = LIMIT_ERROR;

    // Негодные кадры отбрасываем до тяжёлой конвертации.
    const valid = rawFiles.slice(0, freeSlots).filter((file) => {
      const reason = invalidReason(file);
      if (reason) fileError.value = reason;
      return !reason;
    });

    // Конвертируем параллельно, отдаём по порядку выбора.
    convertingCount.value += valid.length;
    const results = await Promise.allSettled(valid.map(convertFrame));
    convertingCount.value -= valid.length;
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') options.onFile(result.value);
      else fileError.value = convertError(valid[i], result.reason);
    });
  }

  function handleFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const rawFiles = Array.from(input.files ?? []);
    input.value = '';
    return addFiles(rawFiles);
  }

  // Ctrl+V добавляет кадр
  useEventListener(document, 'paste', (event: ClipboardEvent) => {
    if (options.locked()) return;
    const file = Array.from(event.clipboardData?.files ?? []).find((f) =>
      f.type.startsWith('image/'),
    );
    if (!file) return;
    event.preventDefault();
    addFiles([file]);
  });

  return { fileError, isConverting: computed(() => convertingCount.value > 0), handleFileChange };
}
