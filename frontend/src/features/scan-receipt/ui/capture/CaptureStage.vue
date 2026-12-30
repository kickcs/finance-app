<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useIntervalFn } from '@vueuse/core';
import { UButton, UIcon } from '@/shared/ui';
import { pluralize } from '@/shared/lib/format/pluralize';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import type { OcrError, OcrErrorReason } from '../../model/ocrError';
import { DEVELOP_MS, MAX_RECEIPT_PHOTOS } from '../../model/usePhotoStep';
import { useReceiptFiles } from '../../model/useReceiptFiles';
import { EASE_OUT, useMotion } from '../motion';
import { FOCUS_RING_ON_DARK } from '../styles';
import DraftBanner, { type DraftPreview } from './DraftBanner.vue';
import FrameStrip from './FrameStrip.vue';

const props = defineProps<{
  previewUrls: string[];
  isOcrLoading: boolean;
  /** Чек по этим кадрам уже распознан: можно вернуться к листу. */
  isOcrSuccess: boolean;
  /** Ответ пришёл: съёмка гаснет, под ней проступает чек. */
  isDeveloping: boolean;
  ocrError: OcrError | null;
  /** Свежий черновик прошлого чека — предложение продолжить */
  draft?: DraftPreview | null;
}>();

const emit = defineEmits<{
  back: [];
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

const isDesktop = useIsDesktop();
const { isCalm } = useMotion();

const cameraInputRef = useTemplateRef<HTMLInputElement>('cameraInput');
const galleryInputRef = useTemplateRef<HTMLInputElement>('galleryInput');
const stage = useTemplateRef<HTMLElement>('stage');
const lens = useTemplateRef<HTMLElement>('lens');
const flash = useTemplateRef<HTMLElement>('flash');

const photosCount = computed(() => props.previewUrls.length);
const isBusy = computed(() => props.isOcrLoading || props.isDeveloping);

const { fileError, isConverting, handleFileChange } = useReceiptFiles({
  photosCount: () => photosCount.value,
  locked: () => isBusy.value,
  onFile: (file) => emit('addFile', file),
});

const OCR_MESSAGES = ['Читаем текст…', 'Ищем суммы…', 'Собираем позиции…'];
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
  if (count > before) nextTick(playShot);
});

/** Вспышка, и новый кадр уменьшается из видоискателя в ленту. */
function playShot() {
  const frame = [...(stage.value?.querySelectorAll<HTMLElement>('[data-frame]') ?? [])].at(-1);
  if (!lens.value || !frame?.animate || isCalm.value) return;
  const from = lens.value.getBoundingClientRect();
  const to = frame.getBoundingClientRect();
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top - to.height / 2;
  const scale = (from.height / to.height) * 0.8;
  frame.animate(
    [
      { transform: `translate(${x}px, ${y}px) scale(${scale})`, zIndex: 20 },
      { transform: 'none', zIndex: 20 },
    ],
    { duration: 420, easing: EASE_OUT },
  );
  flash.value?.animate([{ opacity: 0.7 }, { opacity: 0 }], 260);
}

const activePreviewUrl = computed(() => props.previewUrls[activeIdx.value]);

const canAddMore = computed(() => photosCount.value < MAX_RECEIPT_PHOTOS && !isBusy.value);

const scanLabel = computed(() =>
  photosCount.value > 1
    ? `Распознать ${photosCount.value} ${pluralize(photosCount.value, 'кадр', 'кадра', 'кадров')}`
    : 'Распознать',
);

interface ErrorAction {
  label: string;
  run: () => void;
}
/** Главная кнопка — то, что поможет именно в этом случае. */
const ERROR_ACTIONS: Record<OcrErrorReason, { side: ErrorAction; main: ErrorAction }> = {
  photo: {
    side: { label: 'Другое фото', run: () => emit('resetPhoto') },
    main: { label: 'Попробовать снова', run: () => emit('scan') },
  },
  service: {
    side: { label: 'Повторить', run: () => emit('scan') },
    main: { label: 'Вписать вручную', run: () => emit('manual') },
  },
  offline: {
    side: { label: 'Вручную', run: () => emit('manual') },
    main: { label: 'Попробовать снова', run: () => emit('scan') },
  },
};
const errorActions = computed(() => props.ocrError && ERROR_ACTIONS[props.ocrError.reason]);

function openCamera() {
  cameraInputRef.value?.click();
}

function openGallery() {
  galleryInputRef.value?.click();
}

const SHUTTER_BUTTON = `group flex min-w-18 flex-col items-center gap-1 rounded-xl text-body-sm font-medium text-text-secondary-dark ${FOCUS_RING_ON_DARK}`;
const ROUND_ICON =
  'flex size-11.5 items-center justify-center rounded-full bg-surface-dark text-white transition-transform duration-150 group-active:scale-[0.97] motion-reduce:transition-none';
// Вёрстка одна, на компьютере колонка просто не шире 35rem
const columnClass = computed(() => (isDesktop.value ? 'mx-auto w-full max-w-[35rem]' : undefined));
</script>

<template>
  <section
    ref="stage"
    aria-label="Съёмка чека"
    data-testid="capture-stage"
    :style="{ '--develop-ms': `${DEVELOP_MS}ms` }"
  >
    <div
      :class="
        cn(
          'absolute inset-0 flex flex-col bg-background-dark text-white',
          'pt-[var(--safe-area-inset-top)] pb-[calc(1rem+var(--safe-area-inset-bottom))]',
          isDeveloping && 'developing',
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

      <header class="flex shrink-0 items-center gap-1 px-1.5 pr-4">
        <button
          type="button"
          aria-label="Назад"
          :class="cn('flex h-13 w-11 items-center justify-center rounded-xl', FOCUS_RING_ON_DARK)"
          @click="emit('back')"
        >
          <UIcon name="arrow_back" size="sm" />
        </button>
        <h1 class="flex-1 text-body-lg font-semibold">Новый чек</h1>
        <button
          v-if="photosCount > 0 && !isBusy"
          type="button"
          :class="cn('min-h-11 rounded-md text-sm font-medium', FOCUS_RING_ON_DARK)"
          @click="emit('resetPhoto')"
        >
          Начать заново
        </button>
      </header>

      <div class="min-h-0 flex-1 px-4">
        <div
          ref="lens"
          :class="cn('lens relative h-full overflow-hidden rounded-[1.125rem]', columnClass)"
        >
          <template v-if="photosCount === 0">
            <DraftBanner
              v-if="draft"
              class="absolute inset-x-3 top-3 z-10"
              :draft="draft"
              @resume="emit('continueDraft')"
              @discard="emit('discardDraft')"
            />
            <div
              :class="
                cn(
                  'viewfinder absolute inset-x-5.5 bottom-5.5 flex flex-col items-center justify-center gap-1.5 px-5 text-center',
                  draft ? 'top-34.5' : 'top-5.5',
                )
              "
            >
              <p class="text-body-lg font-semibold">Наведите камеру на чек</p>
              <p class="max-w-80 text-sm text-text-secondary-dark">
                Нужен весь чек, без теней. Длинный снимите частями, до трёх кадров.
              </p>
            </div>
          </template>

          <template v-else>
            <img
              :key="activePreviewUrl"
              :src="activePreviewUrl"
              alt="Фото чека"
              :class="
                cn(
                  'photo-in absolute inset-0 size-full object-contain',
                  ocrError?.reason === 'photo' && !isBusy && 'blur-[2px] brightness-[0.55]',
                )
              "
            />
            <!-- Пока ответа нет, луч ходит туда-обратно: сколько ждать, неизвестно -->
            <div
              v-if="isOcrLoading"
              class="beam absolute inset-0"
              aria-hidden="true"
              data-testid="beam-waiting"
            />
          </template>
          <div ref="flash" class="pointer-events-none absolute inset-0 bg-white opacity-0" />
        </div>
      </div>

      <div class="shrink-0 px-4 pt-3">
        <div :class="columnClass">
          <p
            v-if="fileError"
            role="alert"
            class="mb-3 flex items-center gap-2 rounded-xl bg-danger px-3.5 py-3 text-sm font-medium"
          >
            <UIcon name="warning" size="sm" class="shrink-0" />
            {{ fileError }}
          </p>

          <div
            v-if="photosCount === 0"
            class="grid grid-cols-[1fr_5rem_1fr] items-center justify-items-center pt-1"
          >
            <button type="button" :class="SHUTTER_BUTTON" @click="openGallery">
              <span :class="ROUND_ICON"><UIcon name="photo_library" size="md" /></span>
              Галерея
            </button>
            <button
              type="button"
              aria-label="Сфотографировать"
              class="flex size-18 items-center justify-center rounded-full bg-white text-background-dark ring-2 ring-white ring-offset-3 ring-offset-background-dark transition-transform duration-150 active:scale-[0.93] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-hover"
              @click="openCamera"
            >
              <UIcon name="photo_camera" size="lg" />
            </button>
            <button type="button" :class="SHUTTER_BUTTON" @click="emit('manual')">
              <span :class="ROUND_ICON"><UIcon name="edit" size="md" /></span>
              Вручную
            </button>
          </div>

          <template v-else>
            <FrameStrip
              v-if="!isBusy"
              :preview-urls="previewUrls"
              :active-index="activeIdx"
              :can-add-more="canAddMore"
              @select="activeIdx = $event"
              @remove="emit('removeFile', $event)"
              @open-camera="openCamera"
              @open-gallery="openGallery"
            />

            <p
              v-if="isOcrLoading"
              class="flex h-12 items-center justify-center text-base font-semibold"
              aria-hidden="true"
              data-testid="ocr-status"
            >
              <span :key="messageIndex" class="status-in">{{ OCR_MESSAGES[messageIndex] }}</span>
            </p>
            <div v-else-if="isDeveloping" class="h-12" />

            <!-- Фото остаётся на виду: по нему понятно, что переснять -->
            <div v-else-if="ocrError" role="alert">
              <p class="font-semibold">{{ ocrError.message }}</p>
              <p class="mt-0.5 text-sm text-text-secondary-dark">
                {{ ocrError.advice }}
              </p>
              <details v-if="ocrError.details" class="group">
                <summary
                  :class="
                    cn(
                      'flex h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-lg text-body-sm text-text-secondary-dark',
                      FOCUS_RING_ON_DARK,
                    )
                  "
                >
                  Подробности
                  <UIcon
                    name="expand_more"
                    size="xs"
                    class="transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <p
                  class="mb-2 max-h-24 overflow-y-auto break-all text-body-sm text-text-secondary-dark"
                >
                  {{ ocrError.details }}
                </p>
              </details>
              <div v-if="errorActions" class="mt-2 flex gap-2">
                <button
                  type="button"
                  :class="
                    cn(
                      'h-12 w-30 shrink-0 rounded-lg bg-surface-dark text-body font-semibold transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none',
                      FOCUS_RING_ON_DARK,
                    )
                  "
                  @click="errorActions.side.run"
                >
                  {{ errorActions.side.label }}
                </button>
                <UButton size="xl" class="flex-1 px-2" @click="errorActions.main.run">
                  {{ errorActions.main.label }}
                </UButton>
              </div>
            </div>

            <UButton v-else-if="isOcrSuccess" size="xl" full-width @click="emit('openSheet')">
              Вернуться к чеку
            </UButton>
            <UButton v-else size="xl" full-width :loading="isConverting" @click="emit('scan')">
              {{ scanLabel }}
            </UButton>
          </template>
        </div>
      </div>
    </div>

    <button
      v-if="isDeveloping"
      type="button"
      aria-label="Сразу к чеку"
      class="absolute inset-0 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      data-testid="develop-skip"
      @click="emit('skipDevelop')"
    />
  </section>
</template>

<style scoped>
.lens {
  background: radial-gradient(
    120% 80% at 50% 20%,
    var(--color-surface-dark),
    var(--color-card-dark)
  );
}

.viewfinder {
  --corner: linear-gradient(var(--color-text-primary-dark) 0 0);
  --arm: 1.625rem;
  background:
    var(--corner) top left / var(--arm) 2px,
    var(--corner) top left / 2px var(--arm),
    var(--corner) top right / var(--arm) 2px,
    var(--corner) top right / 2px var(--arm),
    var(--corner) bottom left / var(--arm) 2px,
    var(--corner) bottom left / 2px var(--arm),
    var(--corner) bottom right / var(--arm) 2px,
    var(--corner) bottom right / 2px var(--arm);
  background-repeat: no-repeat;
}

.beam {
  animation: beam-wait 1.2s ease-in-out infinite alternate;
}
.beam::before {
  position: absolute;
  inset: -4rem 0 auto;
  height: 4rem;
  background: linear-gradient(
    transparent,
    color-mix(in srgb, var(--color-primary-hover) 50%, transparent)
  );
  border-bottom: 2px solid var(--color-primary-hover);
  content: '';
}
.developing {
  animation: develop var(--develop-ms) ease-in forwards;
}
.photo-in {
  animation: photo-in 220ms ease-out;
}
.status-in {
  animation: status-in 240ms ease-out;
}

@keyframes beam-wait {
  to {
    transform: translateY(100%);
  }
}
@keyframes develop {
  40% {
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: scale(1.03);
  }
}
@keyframes photo-in {
  from {
    opacity: 0.2;
  }
}
@keyframes status-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .beam,
  .developing,
  .photo-in,
  .status-in {
    animation: none;
  }
  .beam {
    transform: translateY(50%);
  }
}
</style>
