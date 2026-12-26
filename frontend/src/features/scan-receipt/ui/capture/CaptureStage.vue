<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useIntervalFn } from '@vueuse/core';
import { UButton, UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { pluralize } from '@/shared/lib/format/pluralize';
import { DEVELOP_MS, MAX_RECEIPT_PHOTOS, type OcrError } from '../../model/usePhotoStep';
import { useReceiptFiles } from '../../model/useReceiptFiles';
import DraftBanner, { type DraftPreview } from './DraftBanner.vue';
import FrameStrip from './FrameStrip.vue';

const props = defineProps<{
  previewUrls: string[];
  isOcrLoading: boolean;
  /** Чек по этим кадрам уже распознан: можно вернуться к листу. */
  isOcrSuccess: boolean;
  /** Ответ пришёл: луч стирает фото, под ним проступает лист. */
  isDeveloping: boolean;
  ocrError: OcrError | null;
  /** Свежий черновик прошлого чека — предложение продолжить */
  draft?: DraftPreview | null;
}>();

const emit = defineEmits<{
  addFile: [file: File];
  removeFile: [index: number];
  resetPhoto: [];
  scan: [];
  /** Не ждать конца проявки. */
  skipDevelop: [];
  openSheet: [];
  manual: [];
  continueDraft: [];
  discardDraft: [];
}>();

const cameraInputRef = useTemplateRef<HTMLInputElement>('cameraInput');
const galleryInputRef = useTemplateRef<HTMLInputElement>('galleryInput');

const photosCount = computed(() => props.previewUrls.length);
const isBusy = computed(() => props.isOcrLoading || props.isDeveloping);

const { fileError, isConverting, handleFileChange } = useReceiptFiles({
  photosCount: () => photosCount.value,
  locked: () => isBusy.value,
  onFile: (file) => emit('addFile', file),
});

const OCR_MESSAGES = ['Читаем текст…', 'Ищем суммы…', 'Почти готово…'];
const messageIndex = ref(0);
const { pause, resume } = useIntervalFn(
  () => (messageIndex.value = (messageIndex.value + 1) % OCR_MESSAGES.length),
  1500,
  { immediate: false },
);
watch(
  () => props.isOcrLoading,
  (loading) => {
    if (loading) {
      messageIndex.value = 0;
      fileError.value = null;
      resume();
    } else {
      pause();
    }
  },
);

// Активный кадр — по умолчанию последний добавленный
const activeIdx = ref(Math.max(props.previewUrls.length - 1, 0));
watch(photosCount, (count, before) => {
  if (count === 0) return;
  activeIdx.value = count > before ? count - 1 : Math.min(activeIdx.value, count - 1);
});
const activePreviewUrl = computed(() => props.previewUrls[activeIdx.value]);

const canAddMore = computed(() => photosCount.value < MAX_RECEIPT_PHOTOS && !isBusy.value);

const scanLabel = computed(() =>
  photosCount.value > 1
    ? `Распознать ${photosCount.value} ${pluralize(photosCount.value, 'кадр', 'кадра', 'кадров')}`
    : 'Распознать',
);

function openCamera() {
  cameraInputRef.value?.click();
}

function openGallery() {
  galleryInputRef.value?.click();
}

const ROUND_BUTTON =
  'flex h-12 w-12 items-center justify-center rounded-full bg-surface-dark text-white transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';
</script>

<template>
  <section
    aria-label="Съёмка чека"
    data-testid="capture-stage"
    :style="{ '--develop-ms': `${DEVELOP_MS}ms` }"
  >
    <div
      :class="
        cn(
          'absolute inset-0 flex flex-col bg-background-dark text-white',
          'pt-[calc(4.25rem+var(--safe-area-inset-top))] pb-[calc(1rem+var(--safe-area-inset-bottom))]',
          isDeveloping && 'capture-developing',
        )
      "
    >
      <input
        ref="cameraInput"
        type="file"
        accept="image/*"
        capture="environment"
        class="hidden"
        data-testid="camera-input"
        @change="handleFileChange"
      />
      <input
        ref="galleryInput"
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        class="hidden"
        data-testid="gallery-input"
        @change="handleFileChange"
      />

      <!-- Диктор слышит начало, а не каждую смену подписи -->
      <p class="sr-only" aria-live="polite">{{ isOcrLoading ? 'Распознаём чек' : '' }}</p>

      <button
        v-if="photosCount > 0 && !isBusy"
        type="button"
        class="absolute right-4 top-[calc(0.5rem+var(--safe-area-inset-top))] flex h-11 items-center gap-1.5 rounded-full bg-surface-dark px-4 text-body-sm font-semibold text-white transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        @click="emit('resetPhoto')"
      >
        <UIcon name="refresh" size="xs" />
        Начать заново
      </button>

      <!-- Кадр -->
      <div class="relative mx-4 min-h-0 flex-1">
        <template v-if="photosCount === 0">
          <DraftBanner
            v-if="draft"
            class="absolute inset-x-0 top-0 z-10"
            :draft="draft"
            @resume="emit('continueDraft')"
            @discard="emit('discardDraft')"
          />
          <div class="viewfinder absolute inset-0 flex items-center justify-center">
            <div class="flex w-full max-w-[17rem] flex-col items-center gap-6 text-center">
              <!-- Силуэт чека: что должно попасть в кадр -->
              <div class="ghost-receipt" aria-hidden="true">
                <span v-for="n in 5" :key="n" />
              </div>
              <div>
                <p class="text-body font-semibold">Наведите камеру на чек</p>
                <p class="mt-1 text-body-sm text-text-secondary-dark">
                  Весь чек в кадре, свет ровный. Длинный чек снимайте частями, до трёх кадров.
                </p>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <img
            :key="activePreviewUrl"
            :src="activePreviewUrl"
            alt="Фото чека"
            class="photo-in absolute inset-0 h-full w-full rounded-2xl object-contain"
          />
          <!-- Пока ответа нет, луч ходит туда-обратно: сколько ждать, неизвестно -->
          <div
            v-if="isOcrLoading"
            class="absolute inset-0 overflow-hidden rounded-2xl"
            aria-hidden="true"
            data-testid="beam-waiting"
          >
            <div class="beam beam-waiting" />
          </div>
        </template>
      </div>

      <!-- Панель -->
      <div class="mx-auto w-full max-w-md shrink-0 px-4 pt-4">
        <p
          v-if="fileError"
          role="alert"
          class="mb-3 flex items-center gap-2 rounded-xl bg-danger px-4 py-3 text-body-sm font-medium text-white"
        >
          <UIcon name="warning" size="sm" class="shrink-0" />
          {{ fileError }}
        </p>

        <!-- Чека ещё нет: галерея, затвор, ручной ввод -->
        <div
          v-if="photosCount === 0"
          class="grid grid-cols-3 items-start justify-items-center pt-1"
        >
          <div class="flex flex-col items-center gap-1.5 pt-3.5">
            <button
              type="button"
              aria-label="Выбрать из галереи"
              :class="ROUND_BUTTON"
              @click="openGallery"
            >
              <UIcon name="photo_library" size="md" />
            </button>
            <span class="text-caption text-text-secondary-dark" aria-hidden="true">Галерея</span>
          </div>

          <button
            type="button"
            aria-label="Сфотографировать"
            class="flex h-20 w-20 items-center justify-center rounded-full border-4 border-primary-hover transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-background-dark"
            @click="openCamera"
          >
            <span
              class="flex h-16 w-16 items-center justify-center rounded-full bg-text-primary-dark"
            >
              <UIcon name="photo_camera" size="lg" class="text-background-dark" />
            </span>
          </button>

          <div class="flex flex-col items-center gap-1.5 pt-3.5">
            <button
              type="button"
              aria-label="Ввести вручную, без чека"
              :class="ROUND_BUTTON"
              @click="emit('manual')"
            >
              <UIcon name="edit" size="md" />
            </button>
            <span class="text-caption text-text-secondary-dark" aria-hidden="true">Вручную</span>
          </div>
        </div>

        <template v-else>
          <FrameStrip
            :preview-urls="previewUrls"
            :active-index="activeIdx"
            :locked="isBusy"
            :can-add-more="canAddMore"
            @select="activeIdx = $event"
            @remove="emit('removeFile', $event)"
            @open-camera="openCamera"
            @open-gallery="openGallery"
          />

          <p
            v-if="isOcrLoading"
            class="flex h-12 items-center justify-center text-body font-medium"
            aria-hidden="true"
            data-testid="ocr-status"
          >
            <span :key="messageIndex" class="status-in">{{ OCR_MESSAGES[messageIndex] }}</span>
          </p>

          <!-- Фото остаётся на виду: по нему понятно, что переснять -->
          <div v-else-if="ocrError" role="alert">
            <p class="text-body font-semibold">{{ ocrError.message }}</p>
            <p class="mt-0.5 text-body-sm text-text-secondary-dark">
              Сделайте свет ярче или снимите ближе, чтобы текст читался.
            </p>
            <details v-if="ocrError.details" class="group">
              <summary
                class="flex h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-lg text-body-sm text-text-secondary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Подробности
                <UIcon
                  name="expand_more"
                  size="xs"
                  class="transition-transform group-open:rotate-180"
                />
              </summary>
              <p
                class="mb-2 max-h-24 overflow-y-auto break-all text-caption text-text-secondary-dark"
              >
                {{ ocrError.details }}
              </p>
            </details>
            <div class="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                class="h-12 rounded-lg bg-surface-dark text-sm font-semibold text-white transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                @click="emit('resetPhoto')"
              >
                Другое фото
              </button>
              <UButton size="xl" class="whitespace-nowrap !px-2 !text-sm" @click="emit('scan')">
                Попробовать снова
              </UButton>
            </div>
          </div>

          <UButton
            v-else-if="isOcrSuccess && !isDeveloping"
            size="xl"
            full-width
            @click="emit('openSheet')"
          >
            Вернуться к чеку
          </UButton>

          <UButton
            v-else-if="!isDeveloping"
            size="xl"
            full-width
            :loading="isConverting"
            @click="emit('scan')"
          >
            <UIcon v-if="!isConverting" name="document_scanner" size="sm" />
            {{ scanLabel }}
          </UButton>

          <div v-else class="h-12" />
        </template>
      </div>
    </div>

    <!-- Луч проявки едет той же кривой, что и край фото: линия всегда стоит на границе -->
    <button
      v-if="isDeveloping"
      type="button"
      aria-label="Пропустить проявку"
      class="absolute inset-0 w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      data-testid="beam-developing"
      @click="emit('skipDevelop')"
    >
      <span class="beam beam-developing" aria-hidden="true" />
    </button>
  </section>
</template>

<style scoped>
.viewfinder {
  --corner: color-mix(in srgb, var(--color-text-primary-dark) 55%, transparent);
  --arm: 1.75rem;
  background:
    linear-gradient(var(--corner) 0 0) top left / var(--arm) 2px,
    linear-gradient(var(--corner) 0 0) top left / 2px var(--arm),
    linear-gradient(var(--corner) 0 0) top right / var(--arm) 2px,
    linear-gradient(var(--corner) 0 0) top right / 2px var(--arm),
    linear-gradient(var(--corner) 0 0) bottom left / var(--arm) 2px,
    linear-gradient(var(--corner) 0 0) bottom left / 2px var(--arm),
    linear-gradient(var(--corner) 0 0) bottom right / var(--arm) 2px,
    linear-gradient(var(--corner) 0 0) bottom right / 2px var(--arm);
  background-repeat: no-repeat;
}

.ghost-receipt {
  display: flex;
  width: 7rem;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1.25rem 0.875rem 1.5rem;
  background: var(--color-surface-dark);
  transform: rotate(-2.6deg);
  mask-image: radial-gradient(circle at 6px 100%, transparent 5px, black 5.5px);
  mask-size: 12px 100%;
}
.ghost-receipt span {
  height: 0.375rem;
  border-radius: 999px;
  background: var(--color-text-tertiary-dark);
}
.ghost-receipt span:first-child {
  width: 55%;
  align-self: center;
}
.ghost-receipt span:nth-child(3) {
  width: 80%;
}
.ghost-receipt span:last-child {
  width: 45%;
  align-self: flex-end;
}

.beam {
  position: absolute;
  inset: 0;
}
.beam::before {
  position: absolute;
  inset: 0 0 auto;
  height: 2px;
  background: var(--color-primary-hover);
  box-shadow:
    0 0 14px 3px var(--color-primary-hover),
    0 0 44px 12px color-mix(in srgb, var(--color-primary-hover) 45%, transparent);
  content: '';
}
.beam-waiting {
  animation: beam-wait 2.2s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite alternate;
}
.beam-developing {
  animation: beam-travel var(--develop-ms) cubic-bezier(0.45, 0.05, 0.55, 0.95) forwards;
}
.capture-developing {
  animation: photo-wipe var(--develop-ms) cubic-bezier(0.45, 0.05, 0.55, 0.95) forwards;
}
.photo-in {
  animation: photo-in 240ms var(--ease-out-quint, ease-out);
}
.status-in {
  animation: status-in 240ms ease-out;
}

@keyframes beam-wait {
  from {
    transform: translateY(1%);
  }
  to {
    transform: translateY(99%);
  }
}
@keyframes beam-travel {
  from {
    transform: translateY(0);
  }
  to {
    transform: translateY(100%);
  }
}
@keyframes photo-wipe {
  from {
    clip-path: inset(0 0 0 0);
  }
  to {
    clip-path: inset(100% 0 0 0);
  }
}
@keyframes photo-in {
  from {
    opacity: 0;
    transform: scale(0.97);
  }
}
@keyframes status-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .beam-waiting,
  .beam-developing,
  .capture-developing,
  .photo-in,
  .status-in {
    animation: none;
  }
  .beam-waiting {
    transform: translateY(50%);
  }
}
</style>
