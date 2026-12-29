<script setup lang="ts">
import { computed, ref } from 'vue';
import { personName, paidByCaption } from '../../model/personName';
import { countItems, decimalText, plainAmount } from '../../model/receiptText';
import { dependentsOf, sumShares } from '../../model/splitView';
import type { ParticipantSummary, ParticipantSummaryItem } from '../../model/types';
import SmoothHeight from '../SmoothHeight.vue';
import { MUTED } from '../styles';
import SplitLine from './SplitLine.vue';
import SplitRow from './SplitRow.vue';

const props = defineProps<{
  person: ParticipantSummary;
  summaries: ParticipantSummary[];
  /** Позиции, свёрнутые в строку «Общее». */
  commonIds: Set<string>;
  currency: string;
}>();

const isExpanded = ref(false);

const money = (value: number) => plainAmount(value, props.currency);

const commonItems = computed(() =>
  isExpanded.value ? [] : props.person.items.filter((item) => props.commonIds.has(item.id)),
);
const lines = computed(() =>
  props.person.items
    .filter((item) => !commonItems.value.includes(item))
    .map((item) => ({ id: item.id, amount: money(item.share), ...describe(item) })),
);
const dependents = computed(() => dependentsOf(props.person.id, props.summaries));
const isEmpty = computed(() => props.person.items.length === 0 && dependents.value.length === 0);

/** Свёрнутая строка говорит только долю, развёрнутая — количество и от какой суммы доля. */
function describe(item: ParticipantSummaryItem) {
  const title = item.name.trim() || 'Без названия';
  const fraction = item.sharedWith > 1 ? `1/${item.sharedWith}` : undefined;
  if (!isExpanded.value) return { title, fraction };
  return {
    title,
    fraction: item.qty === 1 ? undefined : `× ${decimalText(item.qty)}`,
    note: fraction && `${fraction} от ${money(item.lineTotal)}`,
  };
}

const caption = computed(() => {
  const payer = props.summaries.find((person) => person.id === props.person.paidById);
  return payer ? paidByCaption(payer) : countItems(props.person.itemCount);
});
</script>

<template>
  <SplitRow
    data-testid="split-person"
    :name="personName(person)"
    :color="person.color"
    :amount="money(person.total)"
    :caption="caption"
    :expanded="isExpanded"
    @toggle="isExpanded = !isExpanded"
  >
    <SmoothHeight>
      <SplitLine
        v-for="line in lines"
        :key="line.id"
        :title="line.title"
        :fraction="line.fraction"
        :note="line.note"
        :amount="line.amount"
      />
      <SplitLine
        v-if="commonItems.length > 0"
        title="Общее"
        :fraction="`1/${commonItems[0].sharedWith}`"
        :amount="money(sumShares(commonItems))"
      />
      <SplitLine
        v-for="dependent in dependents"
        :key="dependent.id"
        :title="`Платит за: ${personName(dependent)}`"
        :amount="money(dependent.total)"
      />
      <p v-if="isEmpty" :class="MUTED">Ничего не отмечено</p>
    </SmoothHeight>
  </SplitRow>
</template>
