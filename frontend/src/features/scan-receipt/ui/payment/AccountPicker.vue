<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import type { AccountWithBalances } from '@/entities/account';
import { secondPartCandidates, startSecondPart } from '@/features/payment-group';
import { useHaptics } from '@/shared/lib/haptics';
import { cn } from '@/shared/lib/utils';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import ChoiceChip from '../ChoiceChip.vue';
import { LINK } from '../styles';
import SecondAccount from './SecondAccount.vue';

const props = defineProps<{ wizard: ReceiptWizard; accounts: AccountWithBalances[] }>();
const emit = defineEmits<{ picked: [] }>();

const { formData, payer, totalAmount } = props.wizard;
const { trigger } = useHaptics();

const primary = computed(() => props.accounts.find((a) => a.id === formData.value.accountId));
const candidates = computed(() =>
  secondPartCandidates(props.accounts, formData.value.accountId, formData.value.currency),
);
const canSplit = computed(() => !payer.value && !!primary.value && candidates.value.length > 0);

function pick(id: string) {
  trigger('selection');
  const { secondPart } = formData.value;
  formData.value.accountId = id;
  if (!secondPart) {
    emit('picked');
    return;
  }
  // Один счёт не может быть и первым, и вторым
  if (secondPart.accountId === id) secondPart.accountId = null;
}

function addSecond() {
  trigger('selection');
  formData.value.secondPart = startSecondPart(candidates.value);
}
</script>

<template>
  <div>
    <div class="flex flex-wrap gap-2" role="group" aria-label="Счёт">
      <ChoiceChip
        v-for="account in accounts"
        :key="account.id"
        :selected="account.id === formData.accountId"
        :color="account.color"
        @click="pick(account.id)"
      >
        {{ account.name }}
      </ChoiceChip>
    </div>
    <SecondAccount
      v-if="canSplit && primary && formData.secondPart"
      v-model="formData.secondPart"
      :primary="primary"
      :candidates="candidates"
      :total="totalAmount"
      :currency="formData.currency"
    />
    <button
      v-else-if="canSplit"
      type="button"
      :class="cn(LINK, 'mt-1 flex items-center gap-1.5 text-sm')"
      @click="addSecond"
    >
      <UIcon name="add" size="xs" />
      Второй счёт
    </button>
  </div>
</template>
