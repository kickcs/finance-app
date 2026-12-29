<script setup lang="ts">
import { computed, useId } from 'vue';
import { UIcon } from '@/shared/ui';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { FOCUS_RING, INK, MUTED, WARNING } from '../styles';

/** Строка «Итога»: слева кто и сколько, справа за что. */
const props = defineProps<{
  name: string;
  amount: string;
  caption: string;
  /** Точка перед именем; без цвета строка не про человека. */
  color?: string;
  warning?: boolean;
  /** `undefined` — разворачивать нечего. */
  expanded?: boolean;
}>();

const emit = defineEmits<{ toggle: [] }>();

const isDesktop = useIsDesktop();
const linesId = useId();
const canExpand = computed(() => props.expanded !== undefined);
</script>

<template>
  <div
    :class="
      cn(
        'grid',
        isDesktop
          ? 'grid-cols-[10.625rem_minmax(0,1fr)] gap-x-5'
          : 'grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2',
      )
    "
  >
    <component
      :is="canExpand ? 'button' : 'div'"
      :type="canExpand ? 'button' : undefined"
      :aria-expanded="canExpand ? expanded : undefined"
      :aria-controls="canExpand ? linesId : undefined"
      :class="cn('self-start rounded-md py-2 text-left', canExpand && FOCUS_RING)"
      @click="canExpand && emit('toggle')"
    >
      <span :class="cn('block break-words text-sm leading-tight', warning ? WARNING : MUTED)">
        <span
          v-if="color"
          class="mr-1 inline-block size-2 rounded-full align-[1px]"
          :style="{ backgroundColor: color }"
          aria-hidden="true"
        />
        {{ name }}
      </span>
      <b
        :class="
          cn('block text-h3 font-semibold leading-snug tabular-nums', warning ? WARNING : INK)
        "
      >
        {{ amount }}
      </b>
      <small :class="cn('block text-xs leading-snug', MUTED)">
        {{ caption }}
        <UIcon
          v-if="canExpand"
          name="expand_more"
          size="xs"
          :class="
            cn(
              'ml-0.5 inline-block align-[-3px] transition-transform motion-reduce:transition-none',
              expanded && 'rotate-180',
            )
          "
        />
      </small>
    </component>
    <div :id="linesId" :class="cn('py-2.5', isDesktop ? 'text-sm' : 'text-body-sm', INK)">
      <slot />
    </div>
  </div>
</template>
