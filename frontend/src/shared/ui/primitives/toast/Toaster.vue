<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, useTemplateRef, watch } from 'vue';
import { ToastRoot } from 'reka-ui';
import { onClickOutside, useElementSize, useOnline, useTimeoutFn } from '@vueuse/core';
import {
  useToastStack,
  type ToastEntry,
  type ToastVariant,
} from '@/shared/lib/composables/useToast';
import { pluralize } from '@/shared/lib/format/pluralize';
import { cn } from '@/shared/lib/utils';
import { UIcon } from '@/shared/ui/icon';
import ToastPanel from './ToastPanel.vue';
import ToastRing, { type RingState } from './ToastRing.vue';
import ToastViewport from './ToastViewport.vue';

/** Быстрый ответ показываем одним кольцом; подпись нужна, только когда ждать пришлось. */
const SLOW_AFTER_MS = 2500;

const {
  toasts,
  current,
  series,
  isHeld: isClockHeld,
  setPaused,
  setAttached,
  runAction,
  dismiss,
  elapsedOf,
} = useToastStack();

setAttached(true);
onScopeDispose(() => {
  setPaused(false);
  setAttached(false);
});

// Плашка уезжает вместе с последним текстом, а не пустой.
const shown = computed<ToastEntry | undefined>((previous) => current.value ?? previous);

const VARIANT_LOOK: Record<ToastVariant, { icon?: string; color: string }> = {
  default: { icon: 'check', color: 'var(--color-primary)' },
  success: { icon: 'check', color: 'var(--color-success)' },
  error: { icon: 'close', color: 'var(--color-danger)' },
  warning: { icon: 'warning', color: 'var(--color-warning)' },
  undo: { icon: 'undo', color: 'var(--color-primary)' },
  pending: { color: 'var(--color-primary)' },
};

const ringColor = computed(() => {
  const t = shown.value;
  if (!t) return '';
  // Разорванное кольцо всегда красное, какого бы цвета ни была категория.
  if (t.variant === 'error') return VARIANT_LOOK.error.color;
  return t.mark?.color ?? VARIANT_LOOK[t.variant].color;
});

const ringIcon = computed(
  () => shown.value && (shown.value.mark?.icon ?? VARIANT_LOOK[shown.value.variant].icon),
);

const ringState = computed<RingState>(() => {
  const t = shown.value;
  if (!t) return 'closed';
  if (t.busy || t.variant === 'pending') return 'spin';
  if (t.variant === 'error') return 'broken';
  if (t.variant === 'undo' && !t.action) return 'unwind';
  return t.action && Number.isFinite(t.duration) ? 'drain' : 'closed';
});

const isSeries = computed(() => !!shown.value?.series && shown.value.variant !== 'error');
const undoable = computed(() => series.value.filter((t) => t.action));

// --- Раскрытие ---------------------------------------------------------------
const isExpanded = ref(false);
const isHeld = ref(false);
const canExpand = computed(
  () => isSeries.value && !!current.value && (series.value.length > 1 || !!shown.value?.balance),
);
watch(canExpand, (can) => {
  if (!can) isExpanded.value = false;
});
watch([isExpanded, isHeld], ([expanded, held]) => setPaused(expanded || held));
// Плашка закрылась под пальцем: «отпустили» уже не придёт, и следующий тост застыл бы.
watch(current, (t) => {
  if (!t) isHeld.value = false;
});

const isSeriesOpen = computed(() => isExpanded.value && series.value.length > 1);

// --- Ожидание ----------------------------------------------------------------
const isOnline = useOnline();
const isSlow = ref(false);
const slowTimer = useTimeoutFn(() => (isSlow.value = true), SLOW_AFTER_MS, { immediate: false });
watch(
  () => shown.value?.variant === 'pending' && shown.value.id,
  (pendingId) => {
    isSlow.value = false;
    if (pendingId) slowTimer.start();
    else slowTimer.stop();
  },
  { immediate: true },
);
const isRingOnly = computed(
  () => shown.value?.variant === 'pending' && toasts.value.length <= 1 && !isSlow.value,
);

const title = computed(() =>
  isSeriesOpen.value
    ? `${series.value.length} ${pluralize(series.value.length, 'операция', 'операции', 'операций')}`
    : shown.value?.title,
);
const description = computed(() => {
  if (isSeriesOpen.value) return undefined;
  if (shown.value?.variant === 'pending' && !isOnline.value) return 'Ждём сеть';
  return shown.value?.description;
});

const announcement = computed(() => {
  const t = current.value;
  if (!t || t.variant === 'pending') return '';
  return [t.title, t.description].filter(Boolean).join('. ');
});
const isAlert = computed(() => current.value?.variant === 'error');

// --- Размер: плашка тянется за содержимым ------------------------------------
const content = useTemplateRef<HTMLElement>('content');
const { width, height } = useElementSize(content, undefined, { box: 'border-box' });
const size = computed(() =>
  width.value && height.value
    ? { width: `${width.value}px`, height: `${height.value}px` }
    : undefined,
);

// --- Жесты -------------------------------------------------------------------
onClickOutside(content, () => (isExpanded.value = false));

// Reka гасит клик после свайпа позже нашего обработчика, поэтому помним о нём сами.
const isAfterSwipe = ref(false);

function close() {
  const t = current.value;
  if (!t) return;
  isExpanded.value = false;
  const closing = isSeries.value ? series.value : [t];
  for (const { id } of closing) dismiss(id);
}

// Под смахнутой плашкой мог ждать другой тост — он встаёт на место, а не там, где отпустили палец.
function handleSwipeEnd(event: Event) {
  const pill = event.currentTarget as HTMLElement;
  void nextTick(() => {
    if (!current.value) return;
    pill.removeAttribute('data-swipe');
    pill.style.removeProperty('--reka-toast-swipe-end-y');
  });
}

function handleClick() {
  const t = current.value;
  if (!t || isAfterSwipe.value) return;
  if (canExpand.value) isExpanded.value = !isExpanded.value;
  // Тост с кнопкой тапом не закрываем: попадание мимо неё — промах, а не намерение.
  else if (!t.action && t.variant !== 'pending') dismiss(t.id);
}

function handleEscape(event: KeyboardEvent) {
  if (!isExpanded.value) return;
  event.preventDefault();
  isExpanded.value = false;
}
</script>

<template>
  <ToastViewport>
    <!-- `mousedown.prevent`: тап не уводит фокус из поля под плашкой и не ставит её на паузу. -->
    <ToastRoot
      v-if="shown"
      :open="!!current"
      :duration="Infinity"
      data-testid="toast"
      :data-variant="shown.variant"
      class="toast-pill pointer-events-auto relative shrink-0 cursor-default overflow-hidden rounded-[26px] bg-toast-light text-white shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-toast-dark"
      :style="size"
      @update:open="(open: boolean) => !open && close()"
      @pause="isHeld = true"
      @resume="isHeld = false"
      @pointerdown="isAfterSwipe = false"
      @swipe-start="isAfterSwipe = true"
      @swipe-end="handleSwipeEnd"
      @escape-key-down="handleEscape"
      @mousedown.prevent
      @click="handleClick"
    >
      <div
        ref="content"
        data-reka-toast-announce-exclude
        :class="
          cn(
            'w-max max-w-[min(calc(100vw-24px),26rem)]',
            isExpanded && 'min-w-[min(calc(100vw-24px),20rem)]',
          )
        "
      >
        <div class="flex min-h-13 items-center gap-2.5 px-2 py-1.5">
          <ToastRing
            :key="`${shown.id}:${shown.armed}:${ringState}`"
            :state="ringState"
            :color="ringColor"
            :duration="shown.duration"
            :elapsed="elapsedOf(shown)"
            :paused="isClockHeld(shown)"
          >
            <span v-if="isSeries && undoable.length > 1" data-testid="toast-count">
              {{ undoable.length }}
            </span>
            <span v-else-if="shown.mark?.label">{{ shown.mark.label }}</span>
            <UIcon v-else-if="ringIcon" :name="ringIcon" size="sm" filled />
          </ToastRing>

          <template v-if="!isRingOnly">
            <div
              :key="shown.id + shown.variant"
              :class="cn('toast-text min-w-0 flex-1', (!shown.action || isSeriesOpen) && 'pr-3')"
            >
              <p class="text-body leading-tight font-semibold tabular-nums">{{ title }}</p>
              <p v-if="description" class="mt-0.5 text-body-sm leading-tight text-white/62">
                {{ description }}
              </p>
            </div>

            <button
              v-if="shown.action && !isSeriesOpen"
              type="button"
              class="relative h-9 shrink-0 rounded-full bg-white/14 px-3.5 text-body-sm font-semibold whitespace-nowrap transition-opacity before:absolute before:-inset-y-2 before:inset-x-0 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none active:bg-white/22 disabled:opacity-50"
              :disabled="shown.busy"
              @click.stop="runAction(shown.id)"
            >
              {{ shown.action.label }}
            </button>

            <!-- Само не уйдёт — значит, нужен видимый способ убрать. -->
            <button
              v-if="shown.action && shown.duration === Infinity"
              type="button"
              aria-label="Закрыть"
              class="-ml-1.5 grid size-9 shrink-0 place-items-center rounded-full text-white/62 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none active:text-white"
              @click.stop="close"
            >
              <UIcon name="close" size="sm" />
            </button>
          </template>
        </div>

        <ToastPanel v-if="isExpanded" :entries="series" @action="runAction" />
      </div>
    </ToastRoot>
  </ToastViewport>

  <!-- Reka читает тост один раз, при появлении, а у нас текст меняется в той же плашке. -->
  <p class="sr-only" role="status">{{ isAlert ? '' : announcement }}</p>
  <p class="sr-only" role="alert">{{ isAlert ? announcement : '' }}</p>
</template>

<!-- Без scoped: `li` рисует Reka через Teleport, и метка области на него не попадает. -->
<style>
.toast-pill {
  transition:
    width 0.46s var(--ease-out-quint),
    height 0.4s var(--ease-out-quint),
    transform 0.3s var(--ease-out-quint);
}

.toast-pill[data-swipe='move'] {
  transition: none;
  transform: translateY(var(--reka-toast-swipe-move-y));
}

.toast-pill[data-state='open'] {
  animation: toast-pill-in 0.36s var(--ease-out-quint);
}

.toast-pill[data-state='closed'] {
  animation: toast-pill-out 0.22s ease-in forwards;
}

.toast-text {
  animation: toast-text-in 0.26s ease-out 0.06s backwards;
}

@keyframes toast-pill-in {
  from {
    transform: translateY(-140%) scale(0.6);
    opacity: 0;
  }
}

@keyframes toast-pill-out {
  from {
    transform: translateY(var(--reka-toast-swipe-end-y, 0));
  }
  to {
    transform: translateY(-140%) scale(0.8);
    opacity: 0;
  }
}

@keyframes toast-text-in {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .toast-pill {
    transition: none;
  }

  .toast-pill[data-state] {
    animation-name: toast-text-in;
  }

  .toast-pill[data-state='closed'] {
    animation-direction: reverse;
  }
}
</style>
