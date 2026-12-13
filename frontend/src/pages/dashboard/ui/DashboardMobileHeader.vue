<script setup lang="ts">
import { AppHeader } from '@/widgets/header';
import { UIcon, DiscoveryDot } from '@/shared/ui';
import { formatMasked } from '@/shared/lib/format/currency';

defineProps<{
  userName: string;
  greeting: string;
  totalBalance: number;
  currency: string;
  isHidden: boolean;
  isScrolledPastBalance: boolean;
  showSettingsDot?: boolean;
}>();

const emit = defineEmits<{
  'profile-click': [];
  'settings-click': [];
  'balance-click': [];
  'toggle-hidden': [];
}>();
</script>

<template>
  <div class="shrink-0">
    <AppHeader>
      <template #logo>
        <div class="relative w-[220px] h-10 overflow-hidden">
          <!-- Default Greeting State -->
          <button
            type="button"
            aria-label="Перейти в профиль"
            :aria-hidden="isScrolledPastBalance"
            class="absolute inset-0 flex items-center text-left transition-[transform,opacity] duration-300 ease-out cursor-pointer"
            :class="
              isScrolledPastBalance
                ? '-translate-y-full opacity-0 pointer-events-none'
                : 'translate-y-0 opacity-100'
            "
            @click="emit('profile-click')"
          >
            <span
              class="truncate text-body text-text-secondary-light dark:text-text-secondary-dark"
            >
              {{ userName ? `${greeting},` : greeting }}
              <b
                v-if="userName"
                class="font-semibold text-text-primary-light dark:text-text-primary-dark"
              >
                {{ userName }}
              </b>
            </span>
          </button>

          <!-- Sticky Balance State -->
          <button
            type="button"
            aria-label="Перейти к счетам"
            :aria-hidden="!isScrolledPastBalance"
            class="absolute inset-0 flex items-center text-left transition-[transform,opacity] duration-300 ease-out cursor-pointer"
            :class="
              isScrolledPastBalance
                ? 'translate-y-0 opacity-100'
                : 'translate-y-full opacity-0 pointer-events-none'
            "
            @click="emit('balance-click')"
          >
            <span
              class="truncate font-bold text-body tabular-nums tracking-tight text-text-primary-light dark:text-text-primary-dark"
            >
              {{ formatMasked(totalBalance, currency, isHidden) }}
            </span>
          </button>
        </div>
      </template>
      <template #actions>
        <button
          type="button"
          data-testid="toggle-hidden"
          :aria-label="isHidden ? 'Показать суммы' : 'Скрыть суммы'"
          :aria-pressed="isHidden"
          class="w-9 h-9 rounded-xl flex items-center justify-center text-text-secondary-light dark:text-text-secondary-dark hover:bg-surface-light dark:hover:bg-surface-dark transition-colors"
          @click="emit('toggle-hidden')"
        >
          <UIcon :name="isHidden ? 'visibility_off' : 'visibility'" size="sm" />
        </button>
        <div class="relative">
          <button
            type="button"
            aria-label="Настройки дашборда"
            class="w-9 h-9 rounded-xl flex items-center justify-center text-text-secondary-light dark:text-text-secondary-dark hover:bg-surface-light dark:hover:bg-surface-dark transition-colors"
            @click="emit('settings-click')"
          >
            <UIcon name="tune" size="sm" />
          </button>
          <DiscoveryDot :show="showSettingsDot" />
        </div>
      </template>
    </AppHeader>
  </div>
</template>
