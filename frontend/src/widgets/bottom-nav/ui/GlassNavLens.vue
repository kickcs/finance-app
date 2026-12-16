<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';
import type { NavItem } from '@/shared/config/navigation';

/**
 * Линза стеклянной навигации: стекло выделения и окно, в котором ряд иконок окрашен акцентом.
 * Ряд едет навстречу окну, поэтому иконки стоят на месте, а меняется только окно над ними.
 */
defineProps<{ items: NavItem[] }>();
</script>

<template>
  <span aria-hidden="true" class="lens-track pointer-events-none absolute inset-y-0 left-0 z-[2]">
    <span class="lens-glass">
      <span class="absolute inset-0 rounded-[inherit] bg-black/[0.12] dark:bg-white/[0.14]" />
      <span
        class="lens-lift absolute inset-0 rounded-[inherit] bg-white/35 shadow-[inset_0_0_0_0.5px_rgb(255_255_255/0.7),inset_0_1px_1px_rgb(255_255_255/0.5)] dark:bg-white/[0.1]"
      />
    </span>
    <span class="lens-window">
      <span class="lens-row">
        <span class="lens-glint bg-radial from-white/45 to-transparent to-70% dark:from-white/20" />
        <span v-for="item in items" :key="item.id" class="flex">
          <UIcon
            v-if="item.id !== 'add'"
            :name="item.icon"
            size="lg"
            filled
            class="text-primary dark:text-primary-hover"
          />
        </span>
      </span>
    </span>
  </span>
</template>

<style scoped>
/* Двигаются только translate/scale/opacity. Позиция в слотах: --lens-pos во время жеста, иначе
   --lens-i активной вкладки (обе ставит панель). */
.lens-track {
  /* Пружины glisse (k 1024, 2500, 676), подобранные cubic-bezier: linear() Safari ведёт в главном потоке. */
  --lens-move: 190ms cubic-bezier(0.24, 0.16, 0.2, 1);
  --lens-glass: 48;
  --lens-window-w: 62;
  --lens-window-h: 56;
  width: calc(100% / var(--lens-n));
  translate: calc(var(--lens-pos, var(--lens-i)) * 100%) 0;
  transition:
    translate var(--lens-move),
    opacity 150ms ease;
}

.lens-nav[data-lens-held] .lens-track {
  --lens-move: 130ms cubic-bezier(0.25, 0.25, 0.22, 1.02);
}

/* На маршруте не из панели линзы нет, пока палец её не позвал. */
.lens-nav[data-lens-empty]:not([data-lens-held], [data-lens-away]) .lens-track {
  opacity: 0;
}

.lens-row {
  position: absolute;
  inset-block: 0;
  left: calc(var(--lens-window-w) * 0.5px - 50cqw / var(--lens-n));
  width: 100cqw;
  display: grid;
  grid-template-columns: repeat(var(--lens-n), 1fr);
  place-items: center;
  translate: calc(var(--lens-pos, var(--lens-i)) * -100cqw / var(--lens-n)) 0;
  transition: translate var(--lens-move);
}

.lens-glass {
  position: absolute;
  left: 50%;
  top: 50%;
  width: calc(var(--lens-glass) * 1px);
  height: calc(var(--lens-glass) * 1px);
  margin: calc(var(--lens-glass) * -0.5px);
  border-radius: var(--radius-2xl);
  transition: scale 230ms cubic-bezier(0.23, 0.14, 0.21, 1.01);
}

/* Поднятое стекло дорастает ровно до окна с иконками. */
.lens-nav[data-lens-held] .lens-glass {
  scale: calc(var(--lens-window-w) / var(--lens-glass))
    calc(var(--lens-window-h) / var(--lens-glass));
}

.lens-window {
  position: absolute;
  left: 50%;
  top: 50%;
  width: calc(var(--lens-window-w) * 1px);
  height: calc(var(--lens-window-h) * 1px);
  margin: calc(var(--lens-window-h) * -0.5px) calc(var(--lens-window-w) * -0.5px);
  overflow: hidden;
  border-radius: 24px;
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

/* corner-shape не наследуется: его нужно и слоям стекла, которые берут только радиус. */
@supports (corner-shape: squircle) {
  .lens-glass,
  .lens-glass > *,
  .lens-window {
    corner-shape: squircle;
  }

  .lens-glass {
    border-radius: 22px;
  }

  .lens-window {
    border-radius: 26px;
  }
}

/* Без контейнерных единиц ряду не встать под окно: панель тогда показывает свою иконку. */
@supports not (width: 1cqw) {
  .lens-window {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lens-track,
  .lens-nav[data-lens-held] .lens-track {
    --lens-move: 0s;
  }

  .lens-glass {
    transition-duration: 0s;
  }
}
</style>
