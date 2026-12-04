<script setup lang="ts">
import { computed, ref } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';
import { getCurrencyLabel } from '@/shared/lib/format/currency';
import type { AccountWithBalances } from '@/entities/account';
import { useTicketRaisedClass } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import SourceAccountSheet from './SourceAccountSheet.vue';

/** Счёт-источник в «билете»: точка цвета счёта и имя; у многовалютного — ещё и валюта. */
const props = defineProps<{
  accounts: AccountWithBalances[];
  accountId: string | null;
  currency: string | null;
  disabled?: boolean;
  /** См. `SourceAccountSheet`: выбор только среди балансов в этой валюте. */
  onlyCurrency?: string | null;
}>();

const emit = defineEmits<{ select: [accountId: string, currency: string] }>();

const open = ref(false);
const raised = useTicketRaisedClass();

const account = computed(() => props.accounts.find((a) => a.id === props.accountId) ?? null);
const label = computed(() => {
  if (!account.value) return null;
  const multi = account.value.balances.length > 1 && props.currency;
  return multi
    ? `${account.value.name} · ${getCurrencyLabel(props.currency!)}`
    : account.value.name;
});
</script>

<template>
  <button
    type="button"
    :disabled="disabled"
    :aria-label="label ? `Счёт ${label}, сменить` : 'Выбрать счёт'"
    aria-haspopup="dialog"
    :class="
      cn(
        'inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full py-1 pl-2.5 pr-2 text-body-sm font-semibold text-text-primary-light transition-opacity disabled:opacity-60 dark:text-text-primary-dark',
        raised,
      )
    "
    data-testid="source-chip"
    @click="open = true"
  >
    <span
      v-if="account"
      aria-hidden="true"
      class="size-2.5 shrink-0 rounded-full"
      :style="{ backgroundColor: account.color }"
    />
    <span
      :class="
        cn('min-w-0 truncate', !label && 'text-text-tertiary-light dark:text-text-tertiary-dark')
      "
    >
      {{ label ?? 'Счёт' }}
    </span>
    <UIcon
      name="expand_more"
      size="xs"
      class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
    />
  </button>

  <SourceAccountSheet
    v-model:open="open"
    :accounts="accounts"
    :selected-account-id="accountId"
    :selected-currency="currency"
    :only-currency="onlyCurrency"
    @select="(id: string, cur: string) => emit('select', id, cur)"
  />
</template>
