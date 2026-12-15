<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';
import { AccountCard, type AccountWithBalances } from '@/entities/account';
import { cn } from '@/shared/lib/utils';
import { vSharedElement } from '@/shared/lib/view-transition';
import { ACCOUNT_DRAG_HANDLE_BOX } from './dragHandle';

defineProps<{
  account: AccountWithBalances;
  value: number | null;
  currency: string;
}>();

const emit = defineEmits<{
  click: [account: AccountWithBalances];
  move: [accountId: string, delta: -1 | 1];
}>();
</script>

<template>
  <div
    v-shared-element="{ id: `account-${account.id}`, part: 'card' }"
    class="flex items-stretch rounded-xl overflow-hidden bg-card-light dark:bg-card-dark border border-border-light dark:border-border-dark hover:bg-surface-light dark:hover:bg-surface-dark transition-[background-color,transform] duration-150 active:scale-[0.99]"
  >
    <button
      type="button"
      :class="
        cn(
          ACCOUNT_DRAG_HANDLE_BOX,
          'drag-handle touch-none cursor-grab active:cursor-grabbing text-text-tertiary-light dark:text-text-tertiary-dark hover:text-text-secondary-light dark:hover:text-text-secondary-dark transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset',
        )
      "
      :aria-label="`Переместить счёт «${account.name}». Стрелки вверх и вниз меняют порядок`"
      @keydown.up.prevent="emit('move', account.id, -1)"
      @keydown.down.prevent="emit('move', account.id, 1)"
    >
      <UIcon name="drag_indicator" size="sm" />
    </button>

    <AccountCard
      :account="account"
      :value="value"
      :value-currency="currency"
      class="flex-1 min-w-0 !bg-transparent !border-0 !rounded-none !pl-2"
      @click="emit('click', account)"
    />
  </div>
</template>
