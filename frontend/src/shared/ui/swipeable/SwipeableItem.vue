<script setup lang="ts">
import { computed } from 'vue';
import { useSwipe } from '@/shared/lib/hooks/useSwipe';
import { UIcon } from '@/shared/ui';
import type { SwipeAction } from './types';

const props = withDefaults(
  defineProps<{
    /** Left swipe action (delete) - revealed when swiping left */
    leftAction?: SwipeAction;
    /** Right swipe action (edit) - revealed when swiping right */
    rightAction?: SwipeAction;
    /** Disable swipe functionality */
    disabled?: boolean;
    /** Enable full-swipe auto-fire at 200px */
    fullSwipe?: boolean;
    /**
     * Строка внутри сплошной карточки: без собственного скругления и на всю
     * высоту слота — скругление и разделители рисует список-родитель.
     */
    flush?: boolean;
  }>(),
  {
    leftAction: () => ({ icon: 'delete', color: '#ef4444', label: 'Удалить' }),
    rightAction: () => ({ icon: 'edit', color: '#4F46E5', label: 'Изменить' }),
    disabled: false,
    fullSwipe: false,
    flush: false,
  },
);
const emit = defineEmits<{
  'action-left': [];
  'action-right': [];
}>();
const { translateX, isDragging, resetSwipe, handlers } = useSwipe({
  leftEnabled: !!props.leftAction && !props.disabled,
  rightEnabled: !!props.rightAction && !props.disabled,
  fullSwipeThreshold: props.fullSwipe ? 200 : undefined,
  onFullSwipeLeft: () => emit('action-left'),
  onFullSwipeRight: () => emit('action-right'),
});

// Calculate action button opacity based on swipe distance
const leftActionOpacity = computed(() => {
  if (translateX.value >= 0) return 0;
  return Math.min(Math.abs(translateX.value) / 80, 1);
});

const rightActionOpacity = computed(() => {
  if (translateX.value <= 0) return 0;
  return Math.min(translateX.value / 80, 1);
});

// Handle action click when revealed
function handleLeftAction() {
  emit('action-left');
  resetSwipe();
}

function handleRightAction() {
  emit('action-right');
  resetSwipe();
}

// Touch handlers
function onTouchStart(e: TouchEvent) {
  if (props.disabled) return;
  handlers.onTouchStart(e);
}

function onTouchMove(e: TouchEvent) {
  if (props.disabled) return;
  handlers.onTouchMove(e);
}

function onTouchEnd() {
  if (props.disabled) return;
  handlers.onTouchEnd();
}

// Expose resetSwipe for parent components
defineExpose({ resetSwipe });
</script>

<template>
  <div
    class="relative overflow-hidden"
    :class="flush ? 'h-full' : 'rounded-xl'"
    @touchstart.passive="onTouchStart"
    @touchmove="onTouchMove"
    @touchend.passive="onTouchEnd"
  >
    <!-- Кнопки действий рисуем только во время свайпа: в покое они прозрачны и
         закрыты строкой, а в списке это ~16 узлов на строку при монтировании. -->
    <!-- Right action (edit) - shown when swiping right -->
    <div
      v-if="rightAction && translateX > 0"
      class="absolute left-0 top-0 bottom-0 w-20 flex items-center justify-center"
      :style="{
        backgroundColor: rightAction.color,
        opacity: rightActionOpacity,
      }"
      @click="handleRightAction"
    >
      <div class="flex flex-col items-center gap-0.5 text-white">
        <UIcon :name="rightAction.icon" size="md" />
        <span v-if="rightAction.label" class="text-xs font-medium">
          {{ rightAction.label }}
        </span>
      </div>
    </div>

    <!-- Left action (delete) - shown when swiping left -->
    <div
      v-if="leftAction && translateX < 0"
      class="absolute right-0 top-0 bottom-0 w-20 flex items-center justify-center"
      :style="{
        backgroundColor: leftAction.color,
        opacity: leftActionOpacity,
      }"
      @click="handleLeftAction"
    >
      <div class="flex flex-col items-center gap-0.5 text-white">
        <UIcon :name="leftAction.icon" size="md" />
        <span v-if="leftAction.label" class="text-xs font-medium">
          {{ leftAction.label }}
        </span>
      </div>
    </div>

    <!-- Main content -->
    <div
      class="relative bg-card-light dark:bg-card-dark transition-shadow duration-200"
      :class="[isDragging && 'shadow-lg', flush && 'h-full']"
      :style="{
        transform: `translateX(${translateX}px)`,
        transition: isDragging ? 'none' : 'transform 0.2s ease-out',
      }"
      role="group"
      :aria-label="isDragging ? 'Смахните для действия' : undefined"
    >
      <slot />
    </div>
  </div>
</template>
