<script setup lang="ts">
import { computed, ref, useId, watch, type CSSProperties } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { DiscoveryDot } from '@/shared/ui/discovery-dot';
import { cn } from '@/shared/lib/utils';
import { useBottomNav } from '../lib/useBottomNav';
import { useLensScrub } from '../lib/useLensScrub';
import { springCurve } from '../lib/springCurve';
// Карта смещения режима prominent из @wxperia/liquid-glass-vue (MIT).
import displacementMapUrl from '../assets/glass-displacement.png';

const props = withDefaults(
  defineProps<{
    showAddDot?: boolean;
  }>(),
  { showAddDot: false },
);

const emit = defineEmits<{
  'add-click': [];
  'add-dot-dismiss': [];
}>();

const { navItems, activeItem, handleAddClick, handleNavClick } = useBottomNav(emit);

/**
 * Преломление краёв (SVG-фильтр поверх backdrop-filter) рисует только Chromium. WebKit применяет
 * его к пустому слою: на экране ничего, а на CPU пересчёт при каждой перерисовке стекла.
 */
const hasRefraction = /Chrome\/\d/.test(navigator.userAgent);
const filterId = useId();

const warpStyle: CSSProperties = {
  backdropFilter: 'blur(6.56px) saturate(160%)',
  filter: hasRefraction ? `url(#${filterId})` : undefined,
};

const RIM: CSSProperties = {
  position: 'absolute',
  inset: 0,
  borderRadius: '30px',
  pointerEvents: 'none',
  padding: '1.5px',
  WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
  WebkitMaskComposite: 'xor',
  maskComposite: 'exclude',
  boxShadow:
    '0 0 0 0.5px rgba(255, 255, 255, 0.5) inset, 0 1px 3px rgba(255, 255, 255, 0.25) inset, 0 1px 4px rgba(0, 0, 0, 0.35)',
};
const rimGradient = (mid: number, end: number) =>
  `linear-gradient(135deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, ${mid}) 33%, rgba(255, 255, 255, ${end}) 66%, rgba(255, 255, 255, 0) 100%)`;
const rimScreenStyle: CSSProperties = {
  ...RIM,
  mixBlendMode: 'screen',
  opacity: 0.2,
  background: rimGradient(0.12, 0.4),
};
const rimOverlayStyle: CSSProperties = {
  ...RIM,
  mixBlendMode: 'overlay',
  background: rimGradient(0.32, 0.6),
};

// Жёсткость и демпфирование — из glisse (MIT), где они подогнаны под таб-бар iOS 26.
const REST = springCurve(1024, 58.9);
const DRAG = springCurve(2500, 94);
const LIFT = springCurve(676, 47.8);
const LENS_SPRINGS = {
  '--lens-rest-easing': REST.easing,
  '--lens-rest-duration': REST.duration,
  '--lens-drag-easing': DRAG.easing,
  '--lens-drag-duration': DRAG.duration,
  '--lens-lift-easing': LIFT.easing,
  '--lens-lift-duration': LIFT.duration,
};

// Линза стоит на последней активной вкладке и гаснет, когда маршрут не из панели.
const activeIndex = computed(() => navItems.findIndex((item) => item.id === activeItem.value));
const restSlot = ref(Math.max(activeIndex.value, 0));
watch(activeIndex, (index) => {
  if (index >= 0) restSlot.value = index;
});
const navStyle = computed(() => ({
  gridTemplateColumns: `repeat(${navItems.length}, 1fr)`,
  '--lens-n': navItems.length,
  '--lens-i': restSlot.value,
}));

const navRef = ref<HTMLElement | null>(null);
const lensRef = ref<HTMLElement | null>(null);
const { onTabClick } = useLensScrub({
  nav: navRef,
  lens: lensRef,
  count: navItems.length,
  skip: navItems.findIndex((item) => item.id === 'add'),
  activeIndex,
  select: (index) => handleNavClick(navItems[index]),
});
</script>

<template>
  <div class="fixed bottom-4 left-4 right-4 z-40 h-[60px]">
    <svg
      v-if="hasRefraction"
      aria-hidden="true"
      class="absolute inset-0 size-full pointer-events-none"
    >
      <filter :id="filterId" x="-35%" y="-35%" width="170%" height="170%">
        <feImage
          :href="displacementMapUrl"
          x="0"
          y="0"
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid slice"
          result="MAP"
        />
        <feColorMatrix
          in="MAP"
          type="matrix"
          values="0.3 0.3 0.3 0 0 0.3 0.3 0.3 0 0 0.3 0.3 0.3 0 0 0 0 0 1 0"
          result="EDGE_INTENSITY"
        />
        <feComponentTransfer in="EDGE_INTENSITY" result="EDGE_MASK">
          <feFuncA type="discrete" tableValues="0 0.15 1" />
        </feComponentTransfer>
        <!-- Каналы смещаются на разную величину — хроматическая аберрация по краям -->
        <feDisplacementMap
          in="SourceGraphic"
          in2="MAP"
          scale="-80"
          xChannelSelector="R"
          yChannelSelector="B"
          result="RED_DISPLACED"
        />
        <feColorMatrix
          in="RED_DISPLACED"
          type="matrix"
          values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"
          result="RED"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="MAP"
          scale="-92"
          xChannelSelector="R"
          yChannelSelector="B"
          result="GREEN_DISPLACED"
        />
        <feColorMatrix
          in="GREEN_DISPLACED"
          type="matrix"
          values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0"
          result="GREEN"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="MAP"
          scale="-104"
          xChannelSelector="R"
          yChannelSelector="B"
          result="BLUE_DISPLACED"
        />
        <feColorMatrix
          in="BLUE_DISPLACED"
          type="matrix"
          values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0"
          result="BLUE"
        />
        <feBlend in="GREEN" in2="BLUE" mode="screen" result="GB" />
        <feBlend in="RED" in2="GB" mode="screen" result="RGB" />
        <feGaussianBlur in="RGB" stdDeviation="0.2" result="ABERRATED" />
        <feComposite in="ABERRATED" in2="EDGE_MASK" operator="in" result="EDGE_ABERRATION" />
        <feComponentTransfer in="EDGE_MASK" result="INVERTED_MASK">
          <feFuncA type="table" tableValues="1 0" />
        </feComponentTransfer>
        <feComposite in="SourceGraphic" in2="INVERTED_MASK" operator="in" result="CENTER" />
        <feComposite in="EDGE_ABERRATION" in2="CENTER" operator="over" />
      </filter>
    </svg>

    <!-- z-0 замыкает содержимое в своём контексте наложения: блики рамки ложатся поверх -->
    <div
      class="absolute inset-0 z-0 overflow-hidden rounded-[30px] px-3 shadow-[0_12px_40px_rgba(0,0,0,0.25)]"
    >
      <span class="absolute inset-0" :style="warpStyle" />

      <nav
        ref="navRef"
        class="lens-nav relative z-[1] grid h-full items-center justify-items-center"
        :style="navStyle"
        :data-lens-empty="activeIndex < 0 || undefined"
        aria-label="Навигация"
      >
        <template v-for="(item, index) in navItems" :key="item.id">
          <!-- Add Button -->
          <div v-if="item.id === 'add'" class="relative z-10">
            <button
              :aria-label="item.label"
              class="w-[46px] h-[46px] rounded-full flex items-center justify-center bg-gradient-to-br from-primary-hover to-primary text-white shadow-[0_4px_16px_rgba(79,70,229,0.45)] active:scale-[0.92] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:outline-none transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
              @click="handleAddClick"
            >
              <UIcon name="add" size="lg" />
            </button>
            <DiscoveryDot :show="props.showAddDot" size="md" />
          </div>

          <!-- Nav Item -->
          <button
            v-else
            type="button"
            :aria-label="item.label"
            :aria-current="activeItem === item.id ? 'page' : undefined"
            :data-lens-slot="index"
            class="relative z-[1] flex items-center justify-center w-12 h-12 focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:outline-none"
            @click="onTabClick(index, $event)"
          >
            <!-- Активную иконку рисует линза поверх; своя проступает, только когда линза ушла -->
            <UIcon
              :name="item.icon"
              size="lg"
              :filled="activeItem === item.id"
              :data-active="activeItem === item.id || undefined"
              :class="
                cn(
                  'lens-base-icon text-black dark:text-white transition-opacity duration-300 nav-icon',
                  activeItem !== item.id && 'opacity-55 dark:opacity-60',
                )
              "
            />
          </button>
        </template>

        <!-- Линза: стекло выделения и окно, в котором ряд иконок окрашен акцентом. Ряд едет
             навстречу окну, поэтому иконки стоят на месте, а меняется только окно над ними. -->
        <span
          ref="lensRef"
          aria-hidden="true"
          class="lens-track pointer-events-none absolute inset-y-0 left-0 z-[2]"
          :style="LENS_SPRINGS"
        >
          <span class="lens-glass">
            <span class="absolute inset-0 rounded-[inherit] bg-black/[0.12] dark:bg-white/[0.14]" />
            <span
              class="lens-lift absolute inset-0 rounded-[inherit] bg-white/35 shadow-[inset_0_0_0_0.5px_rgb(255_255_255/0.7),inset_0_1px_1px_rgb(255_255_255/0.5)] dark:bg-white/[0.1]"
            />
          </span>
          <span class="lens-window">
            <span class="lens-row">
              <span
                class="lens-glint bg-radial from-white/45 to-transparent to-70% dark:from-white/20"
              />
              <span v-for="item in navItems" :key="item.id" class="flex">
                <UIcon
                  v-if="item.id !== 'add'"
                  :name="item.icon"
                  size="lg"
                  filled
                  class="nav-icon text-primary dark:text-primary-hover"
                />
              </span>
            </span>
          </span>
        </span>
      </nav>
    </div>

    <span aria-hidden="true" :style="rimScreenStyle" />
    <span aria-hidden="true" :style="rimOverlayStyle" />
  </div>
</template>

<style scoped>
/* Bolder icons for glass navbar readability */
.nav-icon :deep(svg) {
  stroke-width: 2.5;
}

/* Линза двигается только translate/scale/opacity: их ведёт композитор. Позиция в слотах —
   --lens-pos во время жеста, иначе --lens-i активной вкладки. Пружины приходят linear()
   в переменных; где linear() нет, переменная невалидна и остаётся ease. */
.lens-nav {
  container-type: inline-size;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.lens-track {
  --lens-window-w: 62px;
  --lens-window-h: 56px;
  width: calc(100% / var(--lens-n));
  translate: calc(var(--lens-pos, var(--lens-i)) * 100%) 0;
  transition-property: translate, opacity;
  transition-duration: var(--lens-rest-duration), 150ms;
  transition-timing-function: var(--lens-rest-easing), ease;
}

.lens-row {
  position: absolute;
  inset-block: 0;
  left: calc(var(--lens-window-w) / 2 - 50cqw / var(--lens-n));
  width: 100cqw;
  display: grid;
  grid-template-columns: repeat(var(--lens-n), 1fr);
  place-items: center;
  translate: calc(var(--lens-pos, var(--lens-i)) * -100cqw / var(--lens-n)) 0;
  transition-property: translate;
  transition-duration: var(--lens-rest-duration);
  transition-timing-function: var(--lens-rest-easing);
}

.lens-nav[data-lens-held] .lens-track {
  transition-duration: var(--lens-drag-duration), 150ms;
  transition-timing-function: var(--lens-drag-easing), ease;
}

.lens-nav[data-lens-held] .lens-row {
  transition-duration: var(--lens-drag-duration);
  transition-timing-function: var(--lens-drag-easing);
}

.lens-nav[data-lens-empty]:not([data-lens-held]) .lens-track {
  opacity: 0;
}

.lens-glass {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 48px;
  height: 48px;
  margin: -24px;
  border-radius: 16px;
  transition-property: scale;
  transition-duration: var(--lens-lift-duration);
  transition-timing-function: var(--lens-lift-easing);
}

/* Поднятое стекло дорастает ровно до окна с иконками. */
.lens-nav[data-lens-held] .lens-glass {
  scale: calc(62 / 48) calc(56 / 48);
}

.lens-window {
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--lens-window-w);
  height: var(--lens-window-h);
  margin: calc(var(--lens-window-h) / -2) calc(var(--lens-window-w) / -2);
  overflow: hidden;
  border-radius: 20px;
}

.lens-lift,
.lens-glint {
  opacity: 0;
  transition: opacity 140ms ease;
}

.lens-nav[data-lens-held] :is(.lens-lift, .lens-glint) {
  opacity: 1;
}

/* Блик стоит в неподвижном ряду, поэтому идёт точно за пальцем, а окно его обрезает. */
.lens-glint {
  position: absolute;
  left: 0;
  top: 50%;
  width: 56px;
  height: 56px;
  margin: -28px;
  border-radius: 50%;
  translate: var(--lens-finger, 0px) 0;
}

.lens-base-icon[data-active] {
  opacity: 0;
}

.lens-nav[data-lens-away] .lens-base-icon[data-active] {
  opacity: 1;
}

@supports (corner-shape: squircle) {
  .lens-glass {
    corner-shape: squircle;
    border-radius: 22px;
  }

  .lens-window {
    corner-shape: squircle;
    border-radius: 26px;
  }
}

/* Без контейнерных единиц ряд не встать под окно: тогда активная иконка остаётся своей. */
@supports not (width: 1cqw) {
  .lens-window {
    display: none;
  }

  .lens-base-icon[data-active] {
    opacity: 1;
  }
}

/* !important перебивает и длительности протяжки из правил [data-lens-held]. */
@media (prefers-reduced-motion: reduce) {
  .lens-track,
  .lens-row,
  .lens-glass {
    transition-duration: 0s !important;
  }
}
</style>
