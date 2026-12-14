<script setup lang="ts">
import { computed } from 'vue';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { DEBT_DIRECTION_COLORS, type DebtDirection } from '@/entities/debt/model/types';
import { formatMasked, COMPACT_BARE_FORMAT } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import { armSharedElement, vSharedElement } from '@/shared/lib/view-transition';
import { summarizeDebtPeople, type DebtPerson } from '../../model/debtPeople';
import { useDashboardContext } from '../../model/dashboardContext';
import './homeEntrance.css';

defineProps<{
  /** Первый вход за сессию: дуги дорисовываются до доли возвращённого. */
  entrance?: boolean;
}>();

const { debts, convert, currency, isHidden, debtsLoading, ratesLoading, nav } =
  useDashboardContext();

const MAX_PEOPLE = 8;
const RING_RADIUS = 31;

const people = computed(() => summarizeDebtPeople(debts.value, convert));
const shown = computed(() => people.value.slice(0, MAX_PEOPLE));
const moreCount = computed(() => people.value.length - shown.value.length);

// Без курсов долг в долларах встал бы в ряд числом сумов — держим скелетон до них.
const isLoading = computed(() => debtsLoading.value || ratesLoading.value);

const TEXT_CLASS: Record<DebtDirection, string> = {
  given: 'text-debt-given-text dark:text-debt-given',
  taken: 'text-debt-received-text dark:text-debt-received',
};
const FILL_CLASS: Record<DebtDirection, string> = {
  given: 'bg-debt-given-light',
  taken: 'bg-debt-received-light',
};
const DIRECTION_WORD: Record<DebtDirection, string> = {
  given: 'вам должны',
  taken: 'вы должны',
};

function displayName(person: DebtPerson): string {
  return person.hasPrivate ? '•••' : person.personName;
}

function amountOf(person: DebtPerson): string {
  return formatMasked(
    person.remaining,
    currency.value,
    isHidden.value || person.hasPrivate,
    COMPACT_BARE_FORMAT,
  );
}

function ariaLabel(person: DebtPerson): string {
  const percent = Math.round(person.repaid * 100);
  return `${displayName(person)}, ${DIRECTION_WORD[person.direction]} ${amountOf(person)}, вернули ${percent}%`;
}

/** Черта между группами: перед первым «вы должны», если до него были «вам должны». */
function startsTakenGroup(index: number): boolean {
  return (
    index > 0 &&
    shown.value[index].direction === 'taken' &&
    shown.value[index - 1].direction === 'given'
  );
}

// Сумма кольца перетекает в экран: один долг — в экран долга, несколько — в «Записку».
function sharedId(person: DebtPerson): string {
  return person.debts.length === 1 ? `debt-${person.debts[0].id}` : `person-${person.key}`;
}

function open(person: DebtPerson) {
  armSharedElement(sharedId(person));
  if (person.debts.length === 1) nav.toDebt(person.debts[0]);
  else nav.toDebtPerson(person.personName, person.direction);
}
</script>

<template>
  <section v-if="isLoading || people.length > 0" aria-label="Долги">
    <div v-if="isLoading" class="flex gap-2.5" aria-hidden="true">
      <div v-for="i in 4" :key="i" class="w-[70px] shrink-0 flex flex-col items-center gap-2">
        <Skeleton class="size-[66px] rounded-full" />
        <Skeleton class="h-3 w-12 rounded" />
      </div>
    </div>

    <ul
      v-else
      data-testid="home-debt-rings"
      class="flex gap-2.5 overflow-x-auto no-scrollbar -mx-5 px-5 pb-1"
    >
      <template v-for="(person, index) in shown" :key="person.key">
        <li
          v-if="startsTakenGroup(index)"
          aria-hidden="true"
          class="w-px shrink-0 mt-2.5 mb-11 bg-border-light dark:bg-border-dark"
        />
        <li class="w-[70px] shrink-0">
          <button
            type="button"
            :data-testid="`debt-person-${person.key}`"
            :aria-label="ariaLabel(person)"
            class="w-full flex flex-col items-center rounded-xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            @click="open(person)"
          >
            <span class="relative size-[66px] mb-2">
              <svg viewBox="0 0 66 66" class="absolute inset-0" aria-hidden="true">
                <circle
                  cx="33"
                  cy="33"
                  :r="RING_RADIUS"
                  fill="none"
                  :stroke="DEBT_DIRECTION_COLORS[person.direction]"
                  stroke-opacity="0.25"
                  stroke-width="3"
                />
                <circle
                  v-if="person.repaid > 0"
                  data-testid="debt-ring-arc"
                  :class="cn(entrance && 'home-entrance-ring')"
                  :style="entrance ? { '--ring-index': index } : undefined"
                  cx="33"
                  cy="33"
                  :r="RING_RADIUS"
                  fill="none"
                  :stroke="DEBT_DIRECTION_COLORS[person.direction]"
                  stroke-width="3"
                  stroke-linecap="round"
                  pathLength="100"
                  :stroke-dasharray="`${Math.max(1, Math.round(person.repaid * 100))} 100`"
                  transform="rotate(-90 33 33)"
                />
              </svg>
              <span
                :class="
                  cn(
                    'absolute inset-[7px] rounded-full grid place-items-center text-h3 font-bold',
                    FILL_CLASS[person.direction],
                    TEXT_CLASS[person.direction],
                  )
                "
              >
                {{ displayName(person).charAt(0).toUpperCase() }}
              </span>
            </span>
            <span
              class="w-full truncate text-body-sm font-medium text-text-primary-light dark:text-text-primary-dark"
            >
              {{ displayName(person) }}
            </span>
            <span
              v-shared-element="{ id: sharedId(person), part: 'amount' }"
              :class="cn('text-body-sm font-semibold tabular-nums', TEXT_CLASS[person.direction])"
            >
              {{ amountOf(person) }}
            </span>
          </button>
        </li>
      </template>

      <li class="w-[70px] shrink-0">
        <button
          type="button"
          data-testid="debt-rings-all"
          class="w-full flex flex-col items-center rounded-xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          @click="nav.toDebts()"
        >
          <span class="size-[66px] mb-2 p-[7px] grid place-items-center">
            <span
              class="size-full rounded-full grid place-items-center bg-card-light dark:bg-card-dark text-body-sm font-medium text-text-secondary-light dark:text-text-secondary-dark"
            >
              Все
            </span>
          </span>
          <span
            class="text-body-sm font-medium text-text-secondary-light dark:text-text-secondary-dark"
          >
            {{ moreCount > 0 ? `ещё ${moreCount}` : 'долги' }}
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>
