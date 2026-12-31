<script lang="ts">
/** spin — ждём ответа, drain — идёт срок отмены, broken — не вышло, unwind — отменили. */
export type RingState = 'spin' | 'drain' | 'closed' | 'broken' | 'unwind';
</script>

<script setup lang="ts">
/** Кольцо из логотипа: одно на все состояния, поэтому переход между ними читается без слов. */
const props = defineProps<{
  state: RingState;
  color: string;
  duration?: number;
  elapsed?: number;
  paused?: boolean;
}>();

// Только на входе: дальше время ведёт сама анимация, и новая задержка сдвинула бы её дважды.
const startOffset = `${-(props.elapsed ?? 0)}ms`;
</script>

<template>
  <span
    class="toast-ring relative grid size-9 shrink-0 place-items-center text-body-sm font-bold"
    :data-ring="state"
    :style="{ '--ring-base': color }"
  >
    <svg viewBox="0 0 36 36" class="absolute inset-0 size-9" aria-hidden="true">
      <circle class="ring-track" cx="18" cy="18" r="15.5" />
      <circle
        class="ring-arc"
        cx="18"
        cy="18"
        r="15.5"
        pathLength="100"
        :style="
          state === 'drain'
            ? {
                animationDuration: `${duration}ms`,
                animationDelay: startOffset,
                animationPlayState: paused ? 'paused' : 'running',
              }
            : undefined
        "
      />
    </svg>
    <slot />
  </span>
</template>

<style scoped>
/* Цвета категорий рассчитаны на светлый фон — на тёмной плашке их надо высветлить. */
.toast-ring {
  --ring: color-mix(in srgb, var(--ring-base) 68%, white);
  color: var(--ring);
}

svg {
  transform: rotate(-90deg);
}

circle {
  fill: none;
  stroke: var(--ring);
  stroke-width: 3.5;
  stroke-linecap: round;
}

.ring-track {
  opacity: 0.24;
}

.ring-arc {
  stroke-dasharray: 100;
}

[data-ring='spin'] svg {
  animation: ring-spin 0.95s linear infinite;
}

[data-ring='spin'] .ring-arc {
  stroke-dashoffset: 70;
}

[data-ring='closed'] .ring-arc {
  animation: ring-close 0.3s var(--ease-out-quint) both;
}

[data-ring='drain'] .ring-arc {
  animation: ring-drain linear both;
}

[data-ring='unwind'] .ring-arc {
  animation: ring-unwind 0.6s var(--ease-out-quint) both;
}

[data-ring='broken'] .ring-track {
  opacity: 0;
}

[data-ring='broken'] .ring-arc {
  stroke-dasharray: 37 13;
  animation: ring-crack 0.38s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes ring-spin {
  from {
    transform: rotate(-90deg);
  }
  to {
    transform: rotate(270deg);
  }
}

@keyframes ring-close {
  from {
    stroke-dashoffset: 100;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes ring-unwind {
  to {
    stroke-dashoffset: 100;
    opacity: 0;
  }
}

/* Шаги вместо плавного хода: обводка перерисовывается 20 раз в секунду, а не 60. */
@keyframes ring-drain {
  0% {
    stroke-dashoffset: 70;
    animation-timing-function: ease-out;
  }
  5% {
    stroke-dashoffset: 0;
    animation-timing-function: steps(114);
  }
  100% {
    stroke-dashoffset: 100;
  }
}

@keyframes ring-crack {
  from {
    stroke-dasharray: 50 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-ring='spin'] svg {
    animation-duration: 2.4s;
  }

  [data-ring='closed'] .ring-arc,
  [data-ring='broken'] .ring-arc {
    animation: none;
  }
}
</style>
