<script setup lang="ts">
import { computed } from 'vue';
import { splitEvenly } from '@/features/split-expense/model/shares';
import { countItems, countPeople, itemName, plainAmount } from '../../model/receiptText';
import { findCommonItemIds, orderByPayer } from '../../model/splitView';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import ChargeTotals from '../ChargeTotals.vue';
import SheetMeta from '../SheetMeta.vue';
import PersonSplit from './PersonSplit.vue';
import SplitLine from './SplitLine.vue';
import SplitRow from './SplitRow.vue';

/** «Итог»: кто сколько должен и за что. */
const props = defineProps<{ wizard: ReceiptWizard }>();

const {
  items,
  charges,
  currency,
  storeName,
  subtotal,
  formData,
  participants,
  participantSummaries,
  unassignedItems,
} = props.wizard;

const money = (value: number) => plainAmount(value, currency.value);

const people = computed(() => orderByPayer(participantSummaries.value));
const commonIds = computed(() => findCommonItemIds(items.value));

/** Свёрнутые позиции одной строкой: по ней видно, из чего сложилось «Общее» у каждого. */
const common = computed(() => {
  const commonItems = items.value.filter((item) => commonIds.value.has(item.id));
  if (commonItems.length === 0) return null;
  const lines = commonItems.map((item) => ({
    id: item.id,
    name: itemName(item),
    total: props.wizard.getItemWithChargesTotal(item),
  }));
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  const count = commonItems[0].assignedParticipantIds.length;
  return { lines, total, count, perPerson: splitEvenly(total, count, currency.value)[0] };
});

const unassignedTotal = computed(() =>
  unassignedItems.value.reduce((sum, item) => sum + item.lineTotal, 0),
);
</script>

<template>
  <div data-testid="split-list">
    <SheetMeta :store-name="storeName" :date="formData.date">
      {{ countPeople(participants.length) }}
    </SheetMeta>
    <ul class="divide-y divide-border-light dark:divide-border-dark">
      <li v-if="unassignedItems.length > 0">
        <SplitRow
          data-testid="split-unassigned"
          name="Без участника"
          warning
          :amount="money(unassignedTotal)"
          :caption="countItems(unassignedItems.length)"
        >
          <SplitLine
            v-for="item in unassignedItems"
            :key="item.id"
            :title="itemName(item)"
            :amount="money(item.lineTotal)"
          />
        </SplitRow>
      </li>
      <li v-for="person in people" :key="person.id">
        <PersonSplit
          :person="person"
          :summaries="participantSummaries"
          :common-ids="commonIds"
          :currency="currency"
        />
      </li>
      <li v-if="common">
        <SplitRow
          data-testid="split-common"
          :name="`Общее на ${common.count}`"
          :amount="money(common.total)"
          :caption="`по ${money(common.perPerson)}`"
        >
          <SplitLine
            v-for="line in common.lines"
            :key="line.id"
            :title="line.name"
            :amount="money(line.total)"
          />
        </SplitRow>
      </li>
    </ul>
    <ChargeTotals :charges="charges" :subtotal="subtotal" :currency="currency" />
  </div>
</template>
