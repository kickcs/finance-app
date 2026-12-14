<script setup lang="ts">
import { computed } from 'vue';
import { AppHeader } from '@/widgets/header';
import { UButton, UIcon, NotFoundState, Skeleton } from '@/shared/ui';
import { DebtProgressMeter } from '@/entities/debt';
import { OffsetDebtsModal } from '@/features/offset-debts';
import { SettleDebtsSheet } from '@/features/pay-debt';
import { ShareDebtsDrawer } from '@/features/share-debts';
import { formatMasked } from '@/shared/lib/format/currency';
import { pastVerb } from '@/shared/lib/format/personName';
import { vSharedElement } from '@/shared/lib/view-transition';
import { cn } from '@/shared/lib/utils';
import { useDebtPersonPage } from './model/useDebtPersonPage';
import PersonNoteDebtRow from './ui/PersonNoteDebtRow.vue';
import PersonNoteMenuSheet from './ui/PersonNoteMenuSheet.vue';
import PersonNoteHistorySheet from './ui/PersonNoteHistorySheet.vue';

const page = useDebtPersonPage();
const {
  personName,
  displayName,
  direction,
  sharedKey,
  isPrivate,
  isLoading,
  isSettled,
  isNotFound,
  headline,
  debts,
  closedDebts,
  closedTotal,
  remaining,
  progress,
  progressCaption,
  mutual,
  counter,
  counterLabel,
  accounts,
  settle,
  isOffsetOpen,
  offsetPosition,
  isOffsetting,
  openOffset,
  confirmOffset,
  isMenuOpen,
  isHistoryOpen,
  isShareOpen,
  sharePayload,
  hiddenShareCount,
  openMenu,
  openHistory,
  openDebt,
  addDebt,
  openClosed,
  goBack,
} = page;
const { isSettling, isSheetOpen, sheetMode, accountId, settleAll, forgive, openPart, openWork } =
  settle;

const verb = computed(() =>
  direction.value === 'given' ? pastVerb(personName.value, 'Вернул') : 'Отдал',
);

const money = (amount: number, currency: string) =>
  formatMasked(amount, currency, isPrivate.value, { showSymbol: false });

/** Встречная строка без пары в той же валюте — без «Зачесть», только сумма. */
const counterText = computed(() => {
  // Код валюты нужен, только когда у человека их несколько.
  const codes = new Set([...remaining.value, ...counter.value].map((c) => c.currency));
  return counter.value
    .map((c) => money(c.amount, c.currency) + (codes.size > 1 ? ` ${c.currency}` : ''))
    .join(' + ');
});
</script>

<template>
  <div
    class="relative flex h-full flex-col overflow-hidden bg-background-light dark:bg-background-dark"
  >
    <AppHeader show-back blur @back="goBack">
      <template v-if="!isLoading && !isNotFound" #actions>
        <UButton
          variant="ghost"
          size="sm"
          class="!p-2"
          aria-label="Ещё"
          data-testid="person-note-more"
          @click="openMenu"
        >
          <UIcon name="more_horiz" size="sm" />
        </UButton>
      </template>
    </AppHeader>

    <main class="flex-1 overflow-y-auto">
      <div v-if="isLoading" data-testid="person-note-loading" class="space-y-4 px-5 pt-4">
        <Skeleton class="h-5 w-40 rounded" />
        <Skeleton class="h-12 w-56 rounded-lg" />
        <Skeleton class="h-32 rounded-2xl" />
      </div>

      <NotFoundState
        v-else-if="isNotFound"
        data-testid="not-found"
        message="Долгов с этим человеком нет"
      />

      <div v-else class="space-y-6 px-5 pt-2 pb-6" data-testid="person-note">
        <section class="space-y-3">
          <p
            data-testid="person-note-headline"
            :class="
              cn(
                isSettled
                  ? 'text-h2 font-semibold text-text-primary-light dark:text-text-primary-dark'
                  : 'text-body text-text-secondary-light dark:text-text-secondary-dark',
              )
            "
          >
            {{ headline }}
          </p>

          <!-- Цель морфа с кольца главной: тот же id, что у суммы на кольце -->
          <div
            v-if="!isSettled"
            v-shared-element="{ id: `person-${sharedKey}`, part: 'amount' }"
            data-testid="person-note-amount"
            class="space-y-0.5"
          >
            <p
              v-for="item in remaining"
              :key="item.currency"
              :class="
                cn(
                  'font-bold tracking-tight tabular-nums text-text-primary-light dark:text-text-primary-dark',
                  remaining.length > 1 ? 'text-h1' : 'text-display',
                )
              "
            >
              {{ money(item.amount, item.currency) }}
              <span
                class="text-h3 font-semibold text-text-tertiary-light dark:text-text-tertiary-dark"
              >
                {{ item.currency }}
              </span>
            </p>
          </div>

          <DebtProgressMeter
            v-if="progress && !isSettled"
            :total="progress.total"
            :paid="progress.paid"
            :forgiven="progress.forgiven"
            :currency="progress.currency"
            :hidden="isPrivate"
            :label="progressCaption"
          />
        </section>

        <!-- Встречный долг: в той же валюте его гасит зачёт -->
        <section
          v-if="counter.length > 0"
          data-testid="person-note-counter"
          class="flex items-center gap-3 rounded-2xl border border-border-light bg-card-light px-4 py-3 dark:border-border-dark dark:bg-card-dark"
        >
          <span class="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          <span
            class="min-w-0 flex-1 text-body-sm text-text-primary-light dark:text-text-primary-dark"
          >
            {{ counterLabel }}
            <span class="font-semibold tabular-nums">{{ counterText }}</span>
          </span>
          <UButton
            v-for="position in mutual"
            :key="position.currency"
            variant="ghost"
            size="sm"
            data-testid="person-note-offset"
            @click="openOffset(position)"
          >
            Зачесть
            <template v-if="mutual.length > 1">{{ position.currency }}</template>
          </UButton>
        </section>

        <section v-if="debts.length > 0" class="space-y-2">
          <h2
            class="px-1 text-caption-sm font-semibold uppercase tracking-wider text-text-tertiary-light dark:text-text-tertiary-dark"
          >
            Долги
          </h2>
          <div
            class="divide-y divide-border-light overflow-hidden rounded-2xl border border-border-light bg-card-light dark:divide-border-dark dark:border-border-dark dark:bg-card-dark"
          >
            <PersonNoteDebtRow
              v-for="debt in debts"
              :key="debt.id"
              :debt="debt"
              @open="openDebt(debt)"
            />
          </div>
        </section>

        <button
          type="button"
          data-testid="person-note-history-btn"
          class="flex w-full items-center justify-between gap-3 rounded-2xl border border-border-light bg-card-light px-4 py-3 text-left transition-colors hover:bg-surface-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-border-dark dark:bg-card-dark dark:hover:bg-surface-dark"
          @click="openHistory"
        >
          <span class="text-body-sm text-text-primary-light dark:text-text-primary-dark">
            История
            <span class="text-text-tertiary-light dark:text-text-tertiary-dark">
              — {{ direction === 'given' ? 'возвраты' : 'платежи' }} и закрытые
            </span>
          </span>
          <UIcon
            name="chevron_right"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
        </button>
      </div>
    </main>

    <footer
      v-if="!isLoading && !isNotFound"
      class="shrink-0 border-t border-border-light bg-background-light px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-border-dark dark:bg-background-dark"
    >
      <UButton
        v-if="isSettled"
        variant="primary"
        size="lg"
        full-width
        data-testid="person-note-add"
        @click="addDebt"
      >
        {{ direction === 'given' ? 'Дать ещё' : 'Взять ещё' }}
      </UButton>
      <div v-else class="grid grid-cols-2 gap-2">
        <UButton
          variant="primary"
          size="lg"
          full-width
          data-testid="person-note-pay-all"
          :disabled="isSettling"
          @click="settleAll"
        >
          {{ verb }} всё
        </UButton>
        <UButton
          variant="secondary"
          size="lg"
          full-width
          data-testid="person-note-pay-part"
          :disabled="isSettling"
          @click="openPart"
        >
          {{ verb }} часть
        </UButton>
      </div>
    </footer>

    <PersonNoteMenuSheet
      v-model="isMenuOpen"
      :direction="direction"
      :settled="isSettled"
      :can-share="!!sharePayload && sharePayload.debts.length > 0"
      @forgive="forgive"
      @work="openWork"
      @add="addDebt"
      @share="isShareOpen = true"
    />

    <PersonNoteHistorySheet
      v-model="isHistoryOpen"
      :debts="[...debts, ...closedDebts]"
      :direction="direction"
      :accounts="accounts"
      :closed-count="closedDebts.length"
      :closed-total="closedTotal"
      :hidden="isPrivate"
      @open-closed="openClosed"
    />

    <SettleDebtsSheet
      v-model="isSheetOpen"
      :mode="sheetMode"
      :debts="debts"
      :person-name="displayName"
      :direction="direction"
      :accounts="accounts"
      :account-id="accountId"
      @confirm="settle.submitPart"
    />

    <OffsetDebtsModal
      v-model="isOffsetOpen"
      :person-name="displayName"
      :position="offsetPosition"
      :masked="isPrivate"
      :is-offsetting="isOffsetting"
      @confirm="confirmOffset"
    />

    <ShareDebtsDrawer
      v-model="isShareOpen"
      :payload="sharePayload"
      :hidden-count="hiddenShareCount"
    />
  </div>
</template>
