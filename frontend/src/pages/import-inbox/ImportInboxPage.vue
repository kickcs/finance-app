<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { goBackOr } from '@/app/router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { AppHeader } from '@/widgets/header';
import { DivergenceNotice } from '@/features/reconcile-card';
import { transferFee } from '@/entities/transaction/lib/operationBalance';
import { EmptyState, SkeletonListItem, UIcon, UBadge } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { armSharedElement, vSharedElement } from '@/shared/lib/view-transition';
import type { RepaymentGroup } from './model/debtRepayment';
import type { ImportDraft } from './model/importDraft';
import { useImportBatch } from './model/useImportBatch';
import { provideImportReview } from './model/useImportReview';
import AccountBalancesStrip from './ui/AccountBalancesStrip.vue';
import ImportInboxRow from './ui/ImportInboxRow.vue';
import ImportSheets from './ui/ImportSheets.vue';
import RecordAllBar from './ui/RecordAllBar.vue';
import './ui/unfold.css';

const router = useRouter();

const review = provideImportReview({
  openFull({ item }) {
    armSharedElement(`import-${item.id}`);
    router.push({ name: ROUTE_NAMES.IMPORT_CONFIRM, params: { id: item.id } });
  },
});
const { accounts, dashboardSettings, isLoading, loadFailed, ordered, ready, asking } = review;
const { sortOrder, batch, sheets } = review;
const { announcement, failureReason, recordOne, repayOne, recordAll } = useImportBatch(review);

const hiddenAccountIds = computed(() => new Set(dashboardSettings.value?.hidden_account_ids ?? []));

const groups = computed(() =>
  [
    { id: 'ready', title: 'Готовы к записи', total: readyTotal.value, drafts: ready.value },
    { id: 'asking', title: 'Нужен ваш ответ', total: '', drafts: asking.value },
  ].filter(({ drafts }) => drafts.length > 0),
);

const readyCount = computed(() => ready.value.filter(({ status }) => status === 'idle').length);

/** Итог по валютам; больше двух в заголовок не помещается. */
const readyTotal = computed(() => {
  const totals = new Map<string, number>();
  for (const { type, formData } of ready.value) {
    // Перевод между своими счетами — не трата: в итог идёт только комиссия.
    const spent = type === 'transfer' ? transferFee(formData) : formData.amount;
    const signed = type === 'income' ? spent : -spent;
    totals.set(formData.currency, (totals.get(formData.currency) ?? 0) + signed);
  }
  if (totals.size > 2) return '';
  return [...totals]
    .map(([currency, total]) => formatCurrency(total, currency, { showSign: true }))
    .join(', ');
});

/** Раскрыта одна строка: иначе список разъезжается. */
const expandedId = ref<string | null>(null);
function toggle({ item }: ImportDraft) {
  expandedId.value = expandedId.value === item.id ? null : item.id;
}
function collapse({ item }: ImportDraft) {
  if (expandedId.value === item.id) expandedId.value = null;
}

function record(draft: ImportDraft) {
  collapse(draft);
  recordOne(draft);
}
function repay(draft: ImportDraft, group: RepaymentGroup) {
  collapse(draft);
  repayOne(draft, group);
}
function recordEverything() {
  expandedId.value = null;
  recordAll();
}

// Инбокс — это ещё и точка входа TMA (заходят сюда через `replace` без
// истории) и адрес push-уведомлений о новых импортах — тогда «назад» уводить некуда.
function goBack() {
  goBackOr({ name: ROUTE_NAMES.DASHBOARD });
}

const HEADER_BUTTON =
  'relative flex size-9 items-center justify-center rounded-full border border-border-light bg-surface-light text-text-secondary-light outline-none transition-transform active:scale-95 dark:border-border-dark dark:bg-surface-dark dark:text-text-secondary-dark focus-visible:ring-2 focus-visible:ring-primary after:absolute after:-inset-1 disabled:opacity-50';
</script>

<template>
  <div
    class="relative flex h-full flex-col overflow-hidden bg-background-light dark:bg-background-dark"
  >
    <AppHeader show-back class="shrink-0" @back="goBack">
      <template #left>
        <!-- На 360px заголовок, счётчик и две кнопки помещаются в строку впритык. -->
        <div class="-ml-1 flex items-center gap-2">
          <h1
            class="whitespace-nowrap text-lg font-semibold tracking-tight text-text-primary-light dark:text-text-primary-dark"
          >
            На подтверждение
          </h1>
          <UBadge v-if="ordered.length > 0" variant="primary" size="xs" shape="pill">
            {{ ordered.length }}
          </UBadge>
        </div>
      </template>
      <template #actions>
        <div class="flex items-center gap-2">
          <button
            type="button"
            aria-label="Когда спрашивать про кафе"
            :class="HEADER_BUTTON"
            :disabled="!review.profile.value"
            @click="sheets.open('threshold')"
          >
            <UIcon name="tune" size="sm" />
          </button>
          <button
            v-if="ordered.length > 1"
            type="button"
            :aria-label="
              sortOrder === 'newest' ? 'Показать сначала старые' : 'Показать сначала новые'
            "
            :class="HEADER_BUTTON"
            @click="review.toggleSortOrder"
          >
            <UIcon name="swap_vert" size="sm" />
          </button>
        </div>
      </template>
    </AppHeader>

    <main class="flex-1 overflow-y-auto overscroll-contain">
      <div class="mx-auto max-w-xl px-4 pt-4 pb-[calc(6rem+var(--safe-area-inset-bottom))]">
        <!-- Балансы нескрытых счетов — для сверки при разборе импортов -->
        <AccountBalancesStrip
          :accounts="accounts"
          :hidden-account-ids="hiddenAccountIds"
          class="mb-3"
        />

        <DivergenceNotice class="mb-4" />

        <EmptyState
          v-if="loadFailed"
          icon="error"
          title="Не удалось загрузить операции"
          description="Проверьте интернет и попробуйте ещё раз."
          :action="{ label: 'Повторить', onClick: review.retryLoading }"
        />

        <div
          v-else-if="isLoading"
          class="divide-y divide-border-light overflow-hidden rounded-2xl border border-border-light bg-card-light dark:divide-border-dark dark:border-border-dark dark:bg-card-dark"
        >
          <div v-for="i in 5" :key="i" class="px-3 py-2.5">
            <SkeletonListItem />
          </div>
        </div>

        <template v-else>
          <TransitionGroup name="unfold" tag="div">
            <section
              v-for="group in groups"
              :key="group.id"
              class="unfold"
              :aria-labelledby="`${group.id}-title`"
              :data-testid="`group-${group.id}`"
            >
              <div>
                <div class="flex items-baseline justify-between gap-3 px-1 pt-1 pb-2">
                  <h2
                    :id="`${group.id}-title`"
                    class="text-body font-semibold text-text-primary-light dark:text-text-primary-dark"
                  >
                    {{ group.title }}
                  </h2>
                  <span
                    class="shrink-0 text-xs font-medium tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
                  >
                    {{ group.total }}
                  </span>
                </div>
                <TransitionGroup
                  name="unfold"
                  tag="ul"
                  class="mb-4 divide-y divide-border-light overflow-hidden rounded-2xl border border-border-light bg-card-light dark:divide-border-dark dark:border-border-dark dark:bg-card-dark"
                >
                  <li
                    v-for="draft in group.drafts"
                    :key="draft.item.id"
                    v-shared-element="{ id: `import-${draft.item.id}`, part: 'card' }"
                    class="unfold"
                  >
                    <div>
                      <ImportInboxRow
                        :draft="draft"
                        :question="review.questionOf(draft)"
                        :expanded="expandedId === draft.item.id"
                        :failure="failureReason(draft)"
                        @toggle="toggle(draft)"
                        @record="record(draft)"
                        @repay="repay(draft, $event)"
                      />
                    </div>
                  </li>
                </TransitionGroup>
              </div>
            </section>
          </TransitionGroup>

          <EmptyState
            v-if="ordered.length === 0"
            icon="inbox"
            title="Нет импортов на подтверждение"
            description="Перешлите сообщение от банка боту в Telegram — операция появится здесь для проверки."
          />
        </template>
      </div>
    </main>

    <RecordAllBar v-if="!isLoading" :count="readyCount" :batch="batch" @record="recordEverything" />

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <ImportSheets @dismiss="review.dismiss" />
  </div>
</template>
