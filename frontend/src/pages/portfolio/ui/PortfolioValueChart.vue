<script setup lang="ts">
import { computed, ref } from 'vue';
import { UCard } from '@/shared/ui/card';
import { UIcon } from '@/shared/ui/icon';
import { formatDate } from '@/shared/lib/format/date';
import { pluralize } from '@/shared/lib/format/pluralize';
import { formatUsd, type PortfolioValuePoint } from '@/entities/crypto';
import { daysUntilChart, pointDate } from '../model/valueChart';

const props = defineProps<{ points: PortfolioValuePoint[] }>();

const daysLeft = computed(() => daysUntilChart(props.points));

const W = 400;
const H = 140;
const AXIS_FONT_SIZE = 10;
/** Средняя ширина знака подписи оси при AXIS_FONT_SIZE, с запасом. */
const AXIS_CHAR_WIDTH = 5.6;
const P = { t: 10, r: 8, b: 22 };
const ch = H - P.t - P.b;

// Ось не от нуля: стоимость меняется на проценты, от нуля линия была бы плоской.
const range = computed(() => {
  const values = props.points.map((p) => p.usd_value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.12 || Math.max(Math.abs(max) * 0.05, 1);
  return { lo: Math.max(0, min - pad), hi: max + pad, min, max };
});

const yTicks = computed(() =>
  [range.value.max, range.value.min].map((v) => ({
    y: sy(v),
    label: formatUsd(v, { compact: true }),
  })),
);
const padLeft = computed(
  () => Math.ceil(Math.max(...yTicks.value.map((t) => t.label.length)) * AXIS_CHAR_WIDTH) + 6,
);
const cw = computed(() => W - padLeft.value - P.r);

function sx(i: number): number {
  return padLeft.value + (i / Math.max(props.points.length - 1, 1)) * cw.value;
}
function sy(v: number): number {
  const { lo, hi } = range.value;
  return P.t + ch - ((v - lo) / (hi - lo)) * ch;
}

const line = computed(() =>
  props.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(i)},${sy(p.usd_value)}`).join(' '),
);
const area = computed(() => {
  const base = P.t + ch;
  return `${line.value} L${sx(props.points.length - 1)},${base} L${sx(0)},${base} Z`;
});

const shortDate = (point: PortfolioValuePoint) => formatDate(pointDate(point), { format: 'short' });

const xLabels = computed(() => {
  const n = props.points.length;
  const idx = n > 20 ? [0, Math.floor((n - 1) / 2), n - 1] : [0, n - 1];
  return idx.map((i) => ({
    x: sx(i),
    anchor: i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle',
    text: shortDate(props.points[i]),
  }));
});

// Изменение за видимый период включает пополнения, это не прибыль — поэтому без цвета.
const change = computed(() => {
  const first = props.points[0];
  const last = props.points[props.points.length - 1];
  return {
    text: formatUsd(last.usd_value - first.usd_value, { sign: true }),
    since: shortDate(first),
  };
});

const activeIdx = ref<number | null>(null);
const shown = computed(() => props.points[activeIdx.value ?? props.points.length - 1]);

let cachedRect: DOMRect | null = null;
function handlePointerMove(evt: PointerEvent) {
  const svg = evt.currentTarget as SVGSVGElement;
  if (!cachedRect) cachedRect = svg.getBoundingClientRect();
  const svgX = ((evt.clientX - cachedRect.left) / cachedRect.width) * W;
  const step = cw.value / Math.max(props.points.length - 1, 1);
  const i = Math.round((svgX - padLeft.value) / step);
  activeIdx.value = Math.min(props.points.length - 1, Math.max(0, i));
}
function handlePointerLeave() {
  activeIdx.value = null;
  cachedRect = null;
}
</script>

<template>
  <UCard
    v-if="daysLeft > 0"
    variant="bordered"
    class="flex items-center gap-3"
    data-testid="portfolio-chart-placeholder"
  >
    <span
      class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-light text-text-secondary-light dark:bg-surface-dark dark:text-text-secondary-dark"
      aria-hidden="true"
    >
      <UIcon name="trending_up" size="sm" />
    </span>
    <div class="min-w-0">
      <p class="text-body-sm font-medium text-text-primary-light dark:text-text-primary-dark">
        График появится через {{ daysLeft }} {{ pluralize(daysLeft, 'день', 'дня', 'дней') }}
      </p>
      <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
        Стоимость портфеля записывается раз в сутки
      </p>
    </div>
  </UCard>

  <UCard v-else variant="bordered" data-testid="portfolio-value-chart">
    <div class="mb-2 flex items-baseline justify-between gap-3">
      <h3 class="text-body font-semibold text-text-primary-light dark:text-text-primary-dark">
        Стоимость портфеля
      </h3>
      <span
        class="shrink-0 text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        <span class="text-text-secondary-light dark:text-text-secondary-dark">
          {{ change.text }}
        </span>
        с {{ change.since }}
      </span>
    </div>

    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="mx-auto block w-full max-w-[560px] cursor-pointer touch-pan-y"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      :aria-label="`Стоимость портфеля за ${points.length} ${pluralize(points.length, 'день', 'дня', 'дней')}`"
      @pointermove="handlePointerMove"
      @pointerleave="handlePointerLeave"
    >
      <defs>
        <linearGradient id="portfolio-value-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--color-primary)" stop-opacity="0.2" />
          <stop offset="100%" stop-color="var(--color-primary)" stop-opacity="0.02" />
        </linearGradient>
      </defs>

      <template v-for="(tick, ti) in yTicks" :key="ti">
        <line
          :x1="padLeft"
          :y1="tick.y"
          :x2="W - P.r"
          :y2="tick.y"
          stroke-dasharray="4 3"
          stroke-width="1"
          opacity="0.6"
          class="stroke-border-light dark:stroke-border-dark"
        />
        <text
          :x="padLeft - 6"
          :y="tick.y + 3"
          text-anchor="end"
          class="fill-text-tertiary-light dark:fill-text-tertiary-dark"
          :style="{ fontSize: `${AXIS_FONT_SIZE}px` }"
        >
          {{ tick.label }}
        </text>
      </template>

      <path :d="area" fill="url(#portfolio-value-fill)" />
      <path
        :d="line"
        fill="none"
        stroke="var(--color-primary)"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />

      <line
        v-if="activeIdx !== null"
        :x1="sx(activeIdx)"
        :y1="P.t"
        :x2="sx(activeIdx)"
        :y2="P.t + ch"
        stroke="var(--color-primary)"
        stroke-width="1"
        stroke-dasharray="3 3"
        opacity="0.4"
      />
      <circle
        :cx="sx(activeIdx ?? points.length - 1)"
        :cy="sy(shown.usd_value)"
        r="4"
        fill="var(--color-primary)"
        stroke-width="2"
        class="stroke-card-light dark:stroke-card-dark"
      />

      <text
        v-for="label in xLabels"
        :key="label.text + label.anchor"
        :x="label.x"
        :y="H - 6"
        :text-anchor="label.anchor"
        class="fill-text-tertiary-light dark:fill-text-tertiary-dark"
        :style="{ fontSize: `${AXIS_FONT_SIZE}px` }"
      >
        {{ label.text }}
      </text>
    </svg>

    <div
      class="mt-2 flex h-8 items-center gap-2 rounded-lg bg-surface-light px-3 text-sm dark:bg-surface-dark"
    >
      <span class="whitespace-nowrap text-text-secondary-light dark:text-text-secondary-dark">
        {{ shortDate(shown) }}
      </span>
      <span
        class="whitespace-nowrap font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
      >
        {{ formatUsd(shown.usd_value) }}
      </span>
    </div>
  </UCard>
</template>
