<script setup lang="ts">
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import type { PaymentField } from '../../model/missingPayment';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import AccountPicker from './AccountPicker.vue';
import CategoryPicker from './CategoryPicker.vue';
import ExtraFields from './ExtraFields.vue';
import PayerPicker from './PayerPicker.vue';

/** Содержимое одного поля оплаты. */
defineProps<{
  field: PaymentField;
  wizard: ReceiptWizard;
  accounts: AccountWithBalances[];
  categories: Category[];
  payerLocked: boolean;
}>();

const emit = defineEmits<{ picked: [] }>();
</script>

<template>
  <PayerPicker
    v-if="field === 'payer'"
    :wizard="wizard"
    :locked="payerLocked"
    @picked="emit('picked')"
  />
  <AccountPicker
    v-else-if="field === 'account'"
    :wizard="wizard"
    :accounts="accounts"
    @picked="emit('picked')"
  />
  <CategoryPicker
    v-else-if="field === 'category'"
    :wizard="wizard"
    :categories="categories"
    @picked="emit('picked')"
  />
  <ExtraFields v-else :wizard="wizard" />
</template>
