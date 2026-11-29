<script setup lang="ts">
import { UButton } from '@/shared/ui/button';
import { UCard } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import {
  TransactionItem,
  TransactionGroupSkeleton,
  type Transaction,
  type TransactionGroup,
} from '@/entities/transaction';

defineProps<{
  groups: TransactionGroup[];
  loading: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  accountName: (id: string | null) => string;
}>();

defineEmits<{
  loadMore: [];
  transactionClick: [transaction: Transaction];
}>();
</script>

<template>
  <section class="space-y-3" data-testid="currency-operations">
    <h2 class="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
      Операции
    </h2>

    <div v-if="loading && groups.length === 0" class="space-y-4">
      <TransactionGroupSkeleton :count="3" />
    </div>

    <UCard v-else-if="groups.length === 0" variant="bordered" class="py-6">
      <EmptyState
        icon="receipt_long"
        title="Операций пока нет"
        description="Здесь появятся покупки, продажи и переводы этой валюты"
      />
    </UCard>

    <template v-else>
      <div v-for="group in groups" :key="group.date" class="space-y-1.5">
        <p
          class="px-1 text-caption font-medium text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ group.date }}
        </p>
        <UCard
          variant="bordered"
          padding="none"
          class="divide-y divide-border-light dark:divide-border-dark overflow-hidden"
        >
          <TransactionItem
            v-for="tx in group.transactions"
            :key="tx.id"
            :transaction="tx"
            :account-name="accountName(tx.account_id)"
            :to-account-name="tx.to_account_id ? accountName(tx.to_account_id) : undefined"
            data-testid="currency-operation"
            @click="$emit('transactionClick', tx)"
          />
        </UCard>
      </div>

      <UButton
        v-if="hasNextPage"
        variant="ghost"
        class="w-full"
        :loading="isFetchingNextPage"
        @click="$emit('loadMore')"
      >
        Показать ещё
      </UButton>
    </template>
  </section>
</template>
