<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { useHaptics } from '@/shared/lib/haptics';
import { cn } from '@/shared/lib/utils';
import { otherPayers } from '../../model/personName';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import ChoiceChip from '../ChoiceChip.vue';
import { MUTED } from '../styles';

const props = defineProps<{
  wizard: ReceiptWizard;
  /** Чек привязан к операции из импорта: платил точно владелец счёта. */
  locked: boolean;
}>();

const emit = defineEmits<{ picked: [] }>();

const { participants, payerId, payer, formData } = props.wizard;
const { trigger } = useHaptics();

const candidates = computed(() => otherPayers(participants.value));

function pick(id: string | null) {
  trigger('selection');
  payerId.value = id;
  // Чужую оплату мы не записываем, делить её между своими счетами незачем
  if (id) formData.value.secondPart = null;
  emit('picked');
}
</script>

<template>
  <p v-if="locked" :class="cn('flex gap-2 pb-2 text-sm', MUTED)">
    <UIcon name="lock" size="xs" class="mt-0.5 shrink-0" />
    Деньги списали с вашего счёта, поэтому платили вы.
  </p>
  <div v-else class="flex flex-wrap gap-2" role="group" aria-label="Кто платил">
    <ChoiceChip :selected="!payer" @click="pick(null)">Я</ChoiceChip>
    <ChoiceChip
      v-for="person in candidates"
      :key="person.id"
      :selected="payer?.id === person.id"
      @click="pick(person.id)"
    >
      {{ person.name }}
    </ChoiceChip>
  </div>
</template>
