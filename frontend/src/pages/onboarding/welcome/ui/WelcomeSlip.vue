<script setup lang="ts">
/**
 * Живой пример на экране приветствия — та же «расписка», что в картинках шаринга:
 * чек сверху, по линии отрыва — кто сколько должен и куда легла ваша доля.
 * Строки печатаются один раз; на низком экране лишние прячутся по приоритету.
 */
import { tearPoints } from '@/shared/lib/share/shareCard';

defineProps<{ play: boolean }>();

const EDGE_W = 340;
const EDGE_AMP = 6;
const EDGE_H = Math.ceil(EDGE_AMP * 1.7) + 1;

// Сид постоянный: край не должен меняться от захода к заходу
const edgePath = (() => {
  const points = tearPoints(0, EDGE_W, EDGE_AMP, 1612);
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L');
  return `M${line} L${EDGE_W},${EDGE_H} L0,${EDGE_H} Z`;
})();

const now = new Date();
const dateLabel = now.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
const monthGenitive =
  new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })
    .formatToParts(now)
    .find((part) => part.type === 'month')?.value ?? '';

const NBSP = ' ';
const sum = (value: number) => value.toLocaleString('ru-RU').replace(/\s/g, NBSP);
</script>

<template>
  <div class="slip" :class="{ 'is-playing': play }" aria-hidden="true">
    <svg
      class="slip__edge"
      :viewBox="`0 0 ${EDGE_W} ${EDGE_H}`"
      preserveAspectRatio="none"
      focusable="false"
    >
      <path :d="edgePath" />
    </svg>

    <div class="slip__check">
      <div class="row row--brow" style="--i: 0">
        <span class="slip__title">Ужин в чайхане</span>
        <span class="num num--faint">{{ dateLabel }}</span>
      </div>
      <div class="row row--item1" style="--i: 1">
        <span>Плов на троих</span>
        <span class="num">{{ sum(150000) }}</span>
      </div>
      <div class="row row--item2" style="--i: 2">
        <span>Салаты и чай</span>
        <span class="num">{{ sum(90000) }}</span>
      </div>
      <div class="row row--total" style="--i: 3">
        <span>Итого</span>
        <span class="num">{{ sum(240000) }} сўм</span>
      </div>
    </div>

    <div class="slip__stub">
      <div class="row row--split" style="--i: 5">
        <span class="slip__soft">Поровну на троих</span>
        <span class="num num--soft">по {{ sum(80000) }}</span>
      </div>
      <div class="row row--debt" style="--i: 6">
        <i class="rail" />
        <span>Сардор должен вам</span>
        <span class="num num--given">{{ sum(80000) }}</span>
      </div>
      <div class="row row--debt row--paid" style="--i: 7">
        <i class="rail rail--paid" />
        <span class="swap">
          <span class="swap__before">Дилноза должна вам</span>
          <span class="swap__after">Дилноза вернула</span>
        </span>
        <span class="num num--paid">
          <svg class="tick" viewBox="0 0 12 12" focusable="false">
            <path d="M2.5 6.4 4.9 8.7 9.5 3.6" />
          </svg>
          {{ sum(80000) }}
        </span>
      </div>
      <div class="row row--stat" style="--i: 8">
        <span>Кафе в расходах {{ monthGenitive }}</span>
        <span class="num">18%</span>
      </div>
      <div class="bar" style="--i: 9">
        <i style="width: 31%" />
        <i style="width: 14%" />
        <i class="bar__cafe" style="width: 18%" />
        <i style="flex: 1" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.slip {
  --pad: 18px;
  --row: 30px;

  width: 100%;
  max-width: 380px;
  filter: drop-shadow(0 1px 1px var(--slip-shadow-near)) drop-shadow(0 12px 22px var(--slip-shadow));
  font-size: 14px;
  line-height: 1.3;
  color: var(--ink);
}

.slip__edge {
  display: block;
  width: 100%;
  height: 11px;
  margin-bottom: -1px;
  fill: var(--paper);
}

.slip__check,
.slip__stub {
  position: relative;
  background: var(--paper);
  padding-inline: var(--pad);
}

/* Вырезы на линии отрыва — полукруги до подложки, как на карточках шаринга */
.slip__check {
  padding-block: 2px 12px;
  -webkit-mask:
    radial-gradient(circle at 0 100%, transparent 8px, #000 8.5px) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 100%, transparent 8px, #000 8.5px) right / 51% 100% no-repeat;
  mask:
    radial-gradient(circle at 0 100%, transparent 8px, #000 8.5px) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 100%, transparent 8px, #000 8.5px) right / 51% 100% no-repeat;
}

.slip__stub {
  padding-block: 12px 16px;
  margin-top: -1px;
  border-radius: 0 0 10px 10px;
  -webkit-mask:
    radial-gradient(circle at 0 0, transparent 8px, #000 8.5px) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 0, transparent 8px, #000 8.5px) right / 51% 100% no-repeat;
  mask:
    radial-gradient(circle at 0 0, transparent 8px, #000 8.5px) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 0, transparent 8px, #000 8.5px) right / 51% 100% no-repeat;
}

/* Перфорация */
.slip__stub::before {
  content: '';
  position: absolute;
  inset: 0 16px auto;
  height: 2px;
  margin-top: -1px;
  background: radial-gradient(circle, var(--perf) 1px, transparent 1.4px) left / 7px 2px repeat-x;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: var(--row);
}

.row > span:first-of-type {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row--brow {
  min-height: 38px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--hairline);
}

.slip__title {
  font-weight: 600;
}

.slip__soft {
  color: var(--ink-soft);
}

.row--total {
  font-weight: 600;
}

.row--total .num {
  font-weight: 600;
}

.num {
  flex: none;
  font-family: var(--mono);
  font-size: 13.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.num--faint {
  color: var(--ink-faint);
}

.num--soft {
  color: var(--ink-soft);
}

.num--given {
  color: var(--given-text);
}

.num--paid {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ink-faint);
}

/* Рельс в жёлобе: цвет — направление долга */
.rail {
  position: absolute;
  left: calc(var(--pad) * -1 + 8px);
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 1.5px;
  background: var(--given);
  transform-origin: top;
}

.rail--paid {
  background: var(--paid);
}

.swap {
  display: grid;
}

.swap > span {
  grid-area: 1 / 1;
  white-space: nowrap;
}

.swap__before {
  opacity: 0;
}

.tick {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: var(--paid);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.row--stat {
  margin-top: 2px;
}

.bar {
  display: flex;
  gap: 2px;
  height: 6px;
  margin-top: 2px;
}

.bar > i {
  border-radius: 1px;
  background: var(--bar);
}

.bar > i:nth-child(2) {
  background: var(--bar-2);
}

.bar > i:last-child {
  background: var(--bar-3);
}

.bar > .bar__cafe {
  background: var(--color-cat-cafe);
}

/* Низкий экран: сначала уходят строки, без которых история читается.
   Позиции чека — только парой, иначе они не сходятся с «Итого». */
@container welcome-stage (max-height: 320px) {
  .row--split {
    display: none;
  }
}

@container welcome-stage (max-height: 290px) {
  .row--item1,
  .row--item2 {
    display: none;
  }
}

@container welcome-stage (max-height: 236px) {
  .slip {
    --row: 26px;
  }
}

@container welcome-stage (max-height: 212px) {
  .slip {
    display: none;
  }
}

/* Печать: один раз, по строке сверху вниз; в конце Дилноза возвращает долг */
.slip:not(.is-playing) {
  visibility: hidden;
}

@media (prefers-reduced-motion: no-preference) {
  .is-playing {
    --step: 90ms;
    --start: 220ms;
    --paid-at: 1900ms;

    animation: slip-in 420ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }

  .is-playing .row,
  .is-playing .bar {
    animation: row-in 280ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
    animation-delay: calc(var(--start) + var(--i) * var(--step));
  }

  .is-playing .slip__stub::before {
    animation: perf-in 360ms ease-out both;
    animation-delay: calc(var(--start) + 4 * var(--step));
  }

  .is-playing .rail {
    animation: rail-in 260ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
    animation-delay: inherit;
  }

  .is-playing .rail--paid {
    animation:
      rail-in 260ms cubic-bezier(0.2, 0.7, 0.2, 1) both,
      rail-pay 320ms ease both;
    animation-delay: calc(var(--start) + 7 * var(--step)), var(--paid-at);
  }

  .is-playing .swap__before {
    animation: fade-out 220ms ease both var(--paid-at);
  }

  .is-playing .swap__after {
    animation: fade-in 260ms ease both calc(var(--paid-at) + 120ms);
  }

  .is-playing .num--paid {
    animation: num-pay 320ms ease both var(--paid-at);
  }

  .is-playing .tick {
    animation: tick-in 300ms cubic-bezier(0.3, 1.4, 0.5, 1) both calc(var(--paid-at) + 160ms);
  }
}

@keyframes slip-in {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
}

@keyframes row-in {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}

@keyframes perf-in {
  from {
    clip-path: inset(0 100% 0 0);
  }
}

@keyframes rail-in {
  from {
    transform: scaleY(0);
  }
}

@keyframes rail-pay {
  from {
    background: var(--given);
  }
}

@keyframes fade-out {
  from {
    opacity: 1;
  }
}

@keyframes fade-in {
  from {
    opacity: 0;
    transform: translateY(2px);
  }
}

@keyframes num-pay {
  from {
    color: var(--given-text);
  }
}

@keyframes tick-in {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}
</style>
