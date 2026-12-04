<script setup lang="ts">
import { computed, useId, ref, watch } from 'vue';
import { cn, isNonEmpty } from '@/shared/lib/utils';
import {
  formatNumberWithSpaces,
  isPastedInput,
  sanitizeCurrencyInput,
  toPlainNumberString,
} from '@/shared/lib/format/currency';
import { UIcon } from '@/shared/ui';

export interface InputProps {
  modelValue?: string | number;
  type?: 'text' | 'email' | 'password' | 'number' | 'tel' | 'date';
  placeholder?: string;
  label?: string;
  error?: string;
  disabled?: boolean;
  /** `flush` — поле внутри готовой строки списка: без своей рамки, фона и скругления. */
  variant?: 'default' | 'search' | 'currency' | 'flush';
  icon?: string;
  suffix?: string;
  /** Знаков после запятой у `currency`: криптовалюте нужно 8. */
  maxDecimals?: number;
  size?: 'sm' | 'md' | 'lg';
  id?: string;
  min?: string;
  max?: string;
  showPasswordToggle?: boolean;
}

const props = withDefaults(defineProps<InputProps>(), {
  modelValue: '',
  type: 'text',
  placeholder: '',
  variant: 'default',
  size: 'md',
});

const emit = defineEmits<{
  'update:modelValue': [value: string | number];
  clear: [];
  keydown: [event: KeyboardEvent];
  focus: [event: FocusEvent];
  blur: [event: FocusEvent];
}>();

const generatedId = useId();
const inputId = computed(() => props.id || generatedId);

// Password visibility state
const isPasswordVisible = ref(false);

function togglePasswordVisibility() {
  isPasswordVisible.value = !isPasswordVisible.value;
}

// Shake animation state
const isShaking = ref(false);

// Trigger shake animation when error appears
watch(
  () => props.error,
  (newError, oldError) => {
    if (newError && !oldError) {
      isShaking.value = true;
      setTimeout(() => {
        isShaking.value = false;
      }, 400);
    }
  },
);

// Separate ref so trailing dot/zero input state is not lost on each keystroke
const rawInput = ref('');
const isInputFocused = ref(false);

watch(
  () => props.modelValue,
  (val) => {
    if (props.variant !== 'currency' || isInputFocused.value) return;
    const formatted = isNonEmpty(val) ? formatNumberWithSpaces(Number(val)) : '';
    if (rawInput.value !== formatted) rawInput.value = formatted;
  },
  { immediate: true },
);

function handleInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  if (props.variant === 'currency') {
    const sanitized = sanitizeCurrencyInput(value, props.maxDecimals, {
      pasted: isPastedInput(event),
    });
    rawInput.value = sanitized;
    if (!sanitized || sanitized === '.') {
      emit('update:modelValue', '');
    } else {
      const num = parseFloat(sanitized);
      emit('update:modelValue', isNaN(num) ? '' : num);
    }
  } else {
    emit('update:modelValue', value);
  }
}

function handleFocus(event: FocusEvent) {
  if (props.variant === 'currency') {
    isInputFocused.value = true;
    rawInput.value = isNonEmpty(props.modelValue)
      ? toPlainNumberString(Number(props.modelValue))
      : '';
  }
  emit('focus', event);
}

function handleBlur(event: FocusEvent) {
  if (props.variant === 'currency') {
    isInputFocused.value = false;
    const formatted = isNonEmpty(props.modelValue)
      ? formatNumberWithSpaces(Number(props.modelValue))
      : '';
    if (rawInput.value !== formatted) rawInput.value = formatted;
  }
  emit('blur', event);
}

const inputType = computed(() => {
  if (props.variant === 'currency') return 'text';
  if (props.type === 'password' && props.showPasswordToggle && isPasswordVisible.value) {
    return 'text';
  }
  return props.type;
});

const inputMode = computed(() => {
  if (props.variant === 'currency') return 'decimal';
  return undefined;
});

const inputRef = ref<HTMLInputElement | null>(null);

defineExpose({
  focus: () => inputRef.value?.focus(),
});
</script>

<template>
  <div class="flex flex-col gap-1.5 w-full">
    <!-- Label -->
    <label
      v-if="label"
      :for="inputId"
      class="text-xs font-medium text-text-secondary-light dark:text-text-secondary-dark ml-0.5"
    >
      {{ label }}
    </label>

    <!-- Input wrapper -->
    <div
      :class="
        cn(
          'relative flex items-center w-full rounded-lg transition-all duration-150 overflow-hidden',
          'bg-card-light dark:bg-card-dark',
          'border border-border-light dark:border-border-dark',
          'focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/20',
          variant === 'search' && 'bg-surface-light dark:bg-surface-dark border-transparent',
          // Строка списка уже даёт рамку и фон — своя стала бы вторым контуром
          // внутри первого. Тёмные варианты гасим отдельно: `bg-transparent`
          // конфликтует только с `bg-card-light`, а `dark:bg-card-dark` для
          // tailwind-merge — другой ключ, и он бы остался.
          variant === 'flush' &&
            'bg-transparent dark:bg-transparent border-transparent dark:border-transparent rounded-none focus-within:border-transparent focus-within:ring-0',
          error && 'border-danger focus-within:border-danger focus-within:ring-danger/20',
          disabled && 'opacity-50 pointer-events-none',
          isShaking && 'animate-shake',
        )
      "
    >
      <!-- Icon prefix -->
      <UIcon
        v-if="icon || variant === 'search'"
        :name="icon || 'search'"
        size="lg"
        class="text-text-tertiary-light dark:text-text-tertiary-dark pl-3"
      />

      <!-- Input -->
      <input
        :id="inputId"
        ref="inputRef"
        :value="variant === 'currency' ? rawInput : modelValue"
        :type="inputType"
        :inputmode="inputMode"
        :placeholder="placeholder"
        :disabled="disabled"
        :min="min"
        :max="max"
        :aria-invalid="!!error"
        :aria-describedby="error ? `${inputId}-error` : undefined"
        :class="
          cn(
            'bg-transparent border-none outline-none w-full',
            'text-text-primary-light dark:text-text-primary-dark',
            'placeholder:text-text-tertiary-light dark:placeholder:text-text-tertiary-dark',
            size === 'lg' ? 'py-3.5' : size === 'sm' ? 'py-2' : 'py-3',
            icon || variant === 'search' ? 'pl-2' : 'pl-3',
            suffix || variant === 'currency' ? 'pr-2' : 'pr-3',
            // Отступы у `flush` задаёт строка списка, иначе они удвоятся.
            variant === 'flush' && 'px-0',
            variant === 'currency' && 'text-2xl font-semibold min-w-0 flex-1',
            variant !== 'currency' && 'flex-1 min-w-0 text-sm',
          )
        "
        @input="handleInput"
        @keydown="$emit('keydown', $event)"
        @focus="handleFocus"
        @blur="handleBlur"
      />

      <!-- Suffix -->
      <span
        v-if="suffix || variant === 'currency'"
        :class="
          cn(
            'text-text-secondary-light dark:text-text-secondary-dark pr-3 font-medium whitespace-nowrap flex-shrink-0',
            variant === 'currency' && 'text-lg',
          )
        "
      >
        {{ suffix }}
      </span>

      <!-- Password toggle button -->
      <button
        v-if="type === 'password' && showPasswordToggle"
        type="button"
        tabindex="-1"
        class="flex items-center justify-center pr-3 text-text-tertiary-light dark:text-text-tertiary-dark hover:text-text-secondary-light dark:hover:text-text-secondary-dark transition-colors"
        @click="togglePasswordVisibility"
      >
        <UIcon :name="isPasswordVisible ? 'visibility_off' : 'visibility'" size="sm" />
      </button>

      <!-- Error icon -->
      <span
        v-if="error && variant !== 'currency' && !(type === 'password' && showPasswordToggle)"
        class="absolute right-3 text-danger"
      >
        <UIcon name="error" size="sm" />
      </span>
    </div>

    <!-- Error message -->
    <Transition name="slide-fade">
      <span
        v-if="error"
        :id="`${inputId}-error`"
        class="text-xs text-danger ml-0.5 flex items-center gap-1"
        role="alert"
      >
        {{ error }}
      </span>
    </Transition>
  </div>
</template>

<style scoped>
.slide-fade-enter-active {
  transition: all 0.15s ease-out;
}

.slide-fade-leave-active {
  transition: all 0.1s ease-in;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  opacity: 0;
  transform: translateY(-2px);
}
</style>
