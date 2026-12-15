<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

/**
 * Панель долга тянет PersonSelector, ToggleRow и календарь, а вкладка «Долг»
 * почти всегда закрыта — парсить её в кадре старта слайда незачем. Обёртка
 * одна на модуль: `KeepAlive` ниже кэширует по типу компонента, и пересоздание
 * ссылки стирало бы кэш.
 */
const DebtPanel = lazyComponent(() => import('./DebtPanel.vue'));
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useTimeoutFn } from '@vueuse/core';
import { UButton, UTabs } from '@/shared/ui';
import { formatNumberWithSpaces } from '@/shared/lib/format/currency';
import { CATEGORY_IDS } from '@/entities/category';
import type { Category } from '@/entities/category';
import type { AccountWithBalances } from '@/entities/account';
import type { SplitExpenseData, SplitMethod } from '@/features/split-expense';
import type { TransactionFormData, TransactionType } from '../model/useTransactionForm';
import type { DebtPrefill } from '../model/useDebtForm';
import { useHashtags, useRecentTransactions } from '@/entities/transaction';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useHashtagSuggestions } from '../model/useHashtagSuggestions';
import { FeatureHintPopover, useFeatureHints } from '@/features/feature-hints';
import { useSmartDefaults } from '../model/useSmartDefaults';
import { useAmountSuggestions } from '../model/useAmountSuggestions';
import { usePanelState } from '../model/usePanelState';
import { useHaptics } from '@/shared/lib/haptics';
import { validateSecondPart } from '@/features/payment-group/model/paymentParts';
import AmountHeadline from './AmountHeadline.vue';
import ExpensePanel from './ExpensePanel.vue';
import IncomePanel from './IncomePanel.vue';
import TransferPanel from './TransferPanel.vue';
import TransactionMetaRow from './TransactionMetaRow.vue';
import SubmitBar from './SubmitBar.vue';

const props = defineProps<{
  formData: TransactionFormData;
  accounts: AccountWithBalances[];
  expenseCategories: Category[];
  incomeCategories: Category[];
  userCurrency?: string;
  defaultAccountId?: string | null;
  isSubmitting?: boolean;
  isValid?: boolean;
  error?: string | null;
  splitData?: SplitExpenseData;
  splitValidationError?: string | null;
  autofocusAmount?: boolean;
  /** Переход на страницу закончился — можно дорисовывать тяжёлый хвост формы. */
  ready?: boolean;
  /** Десктопная модалка: подвал без safe-area и без компенсации `-mx-4`. */
  flush?: boolean;
  debtPrefill?: DebtPrefill;
}>();

const emit = defineEmits<{
  'update:formData': [value: TransactionFormData];
  submit: [];
  'debt-submitted': [];
  addParticipant: [name: string, fromContacts: boolean, personColor?: string];
  removeParticipant: [id: string];
  updateParticipantAmount: [id: string, amount: number];
  setSplitMethod: [method: SplitMethod];
  setMyShare: [amount: number];
  setIsIncluded: [included: boolean];
  setSplitEnabled: [enabled: boolean];
}>();

function applyTypeChange(newType: TransactionType) {
  emit('update:formData', {
    ...props.formData,
    type: newType,
    categoryId: newType === 'transfer' ? CATEGORY_IDS.TRANSFER : '',
    toAccountId: null,
    toAmount: null,
    toCurrency: null,
    // Оплата с двух счетов — только для расхода и дохода.
    secondPart: newType === 'transfer' || newType === 'debt' ? null : props.formData.secondPart,
  });
}

// Карточке суммы нужны счёт, символ валюты и баланс — то же состояние,
// которым живут панели.
const {
  selectedAccount,
  availableCurrencies,
  isMultiCurrency,
  currencySymbol,
  currentBalance,
  updateField,
  handleAccountChange,
} = usePanelState(props, (_e, value) => emit('update:formData', value));

/**
 * Как долг двинет баланс счёта. Направление и комиссия живут в собственной
 * модели панели (`useDebtForm`), поэтому приходят наверх событием: карточке
 * суммы нужен знак, чтобы показать прогноз остатка так же, как на расходе.
 */
const debtEffect = ref<{ sign: 'minus' | 'plus' | null; extraDebit: number }>({
  sign: null,
  extraDebit: 0,
});

const isDebt = computed(() => props.formData.type === 'debt');

/**
 * Эффект читаем, только пока открыта вкладка долга: панель кэшируется
 * `KeepAlive`, и после ухода на «Расход» последнее значение осталось бы в силе.
 */
const extraDebit = computed(() => (isDebt.value ? debtEffect.value.extraDebit : 0));

const TYPE_TABS = [
  { id: 'expense', label: 'Расход' },
  { id: 'income', label: 'Доход' },
  { id: 'transfer', label: 'Перевод' },
  { id: 'debt', label: 'Долг' },
];

/**
 * Направление движения денег по счёту. Перевод тоже списывает — поэтому на нём
 * виден прогноз остатка, а не просто текущий баланс. У долга знак задаёт
 * направление: «дал» списывает, «взял» пополняет, а с выключенной транзакцией
 * баланс не двигается вовсе.
 */
const amountSign = computed<'minus' | 'plus' | null>(() => {
  if (isDebt.value) return debtEffect.value.sign;
  if (props.formData.type === 'income') return 'plus';
  return 'minus';
});

/**
 * Списание сверх остатка — предупреждаем и на расходе, и на переводе, и на
 * выдаче долга. Считаем здесь, а не берём `hasSufficientFunds`: тот сравнивает
 * только с суммой и о комиссии, которая уходит с того же счёта, не знает.
 */
const showInsufficientFunds = computed(() => {
  if (amountSign.value !== 'minus') return false;
  // `currentBalance` подставляет 0 для невыбранного счёта, а не `undefined`, —
  // сравнивать с ним нечего: карточка в этом случае баланса и не показывает.
  if (!props.formData.accountId) return false;
  return currentBalance.value < props.formData.amount + extraDebit.value;
});

/**
 * Заголовок-переключатель счёта на карточке нужен там, где счёт больше нигде не
 * выбирается. У перевода его задаёт строка «Откуда → Куда» — там он был бы
 * третьим повторением одного и того же; расход, доход и долг выбирают счёт здесь.
 */
const showAccountOnCard = computed(() => props.formData.type !== 'transfer');

const cardBalance = computed(() => (props.formData.accountId ? currentBalance.value : undefined));

/** Оплата с двух счетов — только у расхода и дохода. */
const allowSecondPart = computed(
  () => props.formData.type === 'expense' || props.formData.type === 'income',
);

const submitLabel = computed(() => {
  if (props.formData.type === 'transfer') return 'Перевести';
  if (props.formData.type === 'income') return 'Добавить доход';
  return 'Добавить расход';
});

/**
 * Категория выбрана, только если она есть в списке текущего типа. Голая
 * проверка «строка непустая» пропускала id из query-параметра быстрой кнопки,
 * из чужого типа или удалённой категории: чипы не подсвечены, а кнопка активна.
 */
const hasResolvedCategory = computed(
  () =>
    Boolean(props.formData.categoryId) &&
    availableCategories.value.some((c) => c.id === props.formData.categoryId),
);

const needsCategory = computed(
  () => props.formData.type === 'expense' || props.formData.type === 'income',
);

const canSubmit = computed(
  () => Boolean(props.isValid) && (!needsCategory.value || hasResolvedCategory.value),
);

/**
 * Заблокированная кнопка без объяснения — тупик: пользователь тапает и не
 * понимает, чего не хватает. Называем недостающее прямо над ней.
 */
const submitHint = computed(() => {
  if (canSubmit.value || props.isSubmitting) return null;

  const missing: string[] = [];
  if (!props.formData.accountId) missing.push('счёт');
  if (props.formData.amount <= 0) missing.push('сумму');

  if (props.formData.type === 'transfer') {
    if (!props.formData.toAccountId) missing.push('счёт зачисления');
    // Сумму зачисления просим отдельно, только когда есть из чего её считать:
    // иначе выходило «Укажите сумму и сумму зачисления».
    else if (props.formData.amount > 0 && !props.formData.toAmount) {
      missing.push('сумму зачисления');
    }
  } else if (needsCategory.value && !hasResolvedCategory.value) {
    missing.push('категорию');
  }

  const secondPart = allowSecondPart.value ? props.formData.secondPart : null;
  if (secondPart && !secondPart.accountId) missing.push('второй счёт');
  else if (secondPart && !(secondPart.amount > 0)) missing.push('сумму со второго счёта');

  // Перевод «сам в себя» в той же валюте невалиден, но ничего не «не хватает» —
  // без отдельной ветки кнопка снова гасла бы молча.
  if (
    !missing.length &&
    props.formData.type === 'transfer' &&
    props.formData.toAccountId === props.formData.accountId &&
    props.formData.currency === props.formData.toCurrency
  ) {
    return 'Выберите другой счёт или валюту зачисления';
  }

  // Вторая часть заполнена, но не сходится с итогом — называем, что не так.
  if (!missing.length && secondPart) {
    return validateSecondPart({
      total: props.formData.amount,
      primaryAccountId: props.formData.accountId,
      secondPart,
    });
  }

  if (!missing.length) return null;
  // «счёт и сумму и категорию» — перечисление через «и» читается только на двух
  // элементах; на трёх нужен обычный список.
  const last = missing[missing.length - 1];
  const head = missing.slice(0, -1);
  return `Укажите ${head.length ? `${head.join(', ')} и ${last}` : last}`;
});

const descriptionPlaceholder = computed(() => {
  if (props.formData.type === 'income') return '#зарплата, #фриланс...';
  if (props.formData.type === 'transfer') return '#накопления, #перевод...';
  return '#продукты, #кафе, #такси...';
});

// Hashtag suggestions
const { userId } = useCurrentUser();
const { hashtags } = useHashtags(userId);

const { filtered: filteredHashtags, buildInsertedDescription } = useHashtagSuggestions(
  () => props.formData.description || '',
  hashtags,
);

function insertHashtag(tag: string) {
  emit('update:formData', {
    ...props.formData,
    description: buildInsertedDescription(tag),
  });
}

// Haptic feedback
const { trigger } = useHaptics();

// Feature hints — split expense hint
const { shouldShowHint, dismissHint, markHintShown, getHintConfig } = useFeatureHints();
const showSplitHint = ref(false);
const splitHintConfig = getHintConfig('split-expense');

// Smart defaults (not applicable to debt flow — debt has its own form state)
// Окно 50: питает и smart defaults (сам берёт до 20 нужного типа), и частотный
// топ категорий в CategoryPicker — на 20 смешанных транзакциях топ был слишком шумным
const { transactions } = useRecentTransactions(userId, 50);
const { defaults } = useSmartDefaults(
  transactions,
  () => (props.formData.type === 'debt' ? 'expense' : props.formData.type),
  () => props.formData.accountId,
);

// Частые суммы показывает плита — она же владеет вводом суммы.
// Для перевода и долга композабл сам возвращает пустой список.
const { suggestions } = useAmountSuggestions(
  transactions,
  () => props.formData.type,
  () => props.formData.currency,
  () => props.formData.categoryId,
);

const { start: showSplitHintDelayed, stop: stopSplitHint } = useTimeoutFn(
  () => {
    showSplitHint.value = true;
    markHintShown();
  },
  500,
  { immediate: false },
);

// Apply smart defaults once per type when data becomes available
const smartDefaultsAppliedForType = ref<string | null>(null);

/** Категории, доступные текущему типу, — из них и только из них можно выбирать. */
const availableCategories = computed(() =>
  props.formData.type === 'income' ? props.incomeCategories : props.expenseCategories,
);

watch(
  defaults,
  (val) => {
    if (props.formData.type === 'debt') return;
    if (smartDefaultsAppliedForType.value === props.formData.type) return;
    if (!val.defaultCategoryId && !val.defaultAccountId) return;

    // Подсказка приходит из недавних транзакций и может указывать на категорию,
    // которой в списке текущего типа нет (перевод, удалённая, чужого типа).
    // Тогда ни один чип не подсвечен, а форма считает себя заполненной — и
    // расход уходит с категорией, которую пользователь не выбирал.
    const suggestedCategory =
      val.defaultCategoryId && availableCategories.value.some((c) => c.id === val.defaultCategoryId)
        ? val.defaultCategoryId
        : '';

    if (!props.formData.categoryId && suggestedCategory) {
      const updates: Partial<TransactionFormData> = {
        categoryId: suggestedCategory,
      };
      if (!props.formData.accountId && val.defaultAccountId) {
        updates.accountId = val.defaultAccountId;
      }
      smartDefaultsAppliedForType.value = props.formData.type;
      emit('update:formData', { ...props.formData, ...updates });
    }
  },
  { immediate: true },
);

onMounted(() => {
  if (shouldShowHint('split-expense')) {
    showSplitHintDelayed();
  }
});

// Чанк долга подтягиваем на простое уже после слайда: во время CSS-перехода
// главный поток свободен, и idle-колбэк грузил бы и парсил чанк в кадре въезда.
watch(
  () => props.ready,
  (ready) => {
    if (ready === false) return;
    const prefetchDebtPanel = () => void import('./DebtPanel.vue');
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(prefetchDebtPanel, { timeout: 2000 });
    } else {
      setTimeout(prefetchDebtPanel, 1000);
    }
  },
  { immediate: true },
);

onUnmounted(() => stopSplitHint());

function dismissSplitHint() {
  showSplitHint.value = false;
  dismissHint('split-expense');
}

function handleSplitHintAction() {
  showSplitHint.value = false;
  dismissHint('split-expense');
  emit('setSplitEnabled', true);
}

// Haptic feedback on validation error
watch(
  () => props.error,
  (newError) => {
    if (newError) trigger('error');
  },
);

// Панель расхода рендерится в двух местах — внутри поповера-подсказки и без
// него. Общие пропы и обработчики вынесены, чтобы не дублировать два десятка
// строк привязок.
const expensePanelProps = computed(() => ({
  formData: props.formData,
  accounts: props.accounts,
  categories: props.expenseCategories,
  transactions: transactions.value,
  splitData: props.splitData,
  splitValidationError: props.splitValidationError,
  ready: props.ready !== false,
}));

const expensePanelHandlers = {
  'update:formData': (value: TransactionFormData) => emit('update:formData', value),
  addParticipant: (name: string, fromContacts: boolean, color?: string) =>
    emit('addParticipant', name, fromContacts, color),
  removeParticipant: (id: string) => emit('removeParticipant', id),
  updateParticipantAmount: (id: string, amount: number) =>
    emit('updateParticipantAmount', id, amount),
  setSplitMethod: (method: SplitMethod) => emit('setSplitMethod', method),
  setMyShare: (amount: number) => emit('setMyShare', amount),
  setIsIncluded: (included: boolean) => emit('setIsIncluded', included),
  setSplitEnabled: (enabled: boolean) => emit('setSplitEnabled', enabled),
};
</script>

<template>
  <form
    class="form-root flex flex-1 flex-col transition-opacity duration-200"
    :class="isSubmitting && 'pointer-events-none opacity-60'"
    @submit.prevent="emit('submit')"
  >
    <div class="flex flex-1 flex-col gap-3 px-4 pt-1">
      <AmountHeadline
        :amount="formData.amount"
        :currency="formData.currency"
        :currency-symbol="currencySymbol"
        :available-currencies="availableCurrencies"
        :is-multi-currency="isMultiCurrency"
        :accounts="accounts"
        :account-id="formData.accountId"
        :account-name="showAccountOnCard ? selectedAccount?.name : undefined"
        :account-color="selectedAccount?.color"
        :sign="amountSign"
        :current-balance="cardBalance"
        :show-insufficient-funds="showInsufficientFunds"
        :extra-debit="extraDebit"
        :autofocus="autofocusAmount"
        :second-part="allowSecondPart ? formData.secondPart : null"
        :allow-second-part="allowSecondPart"
        @update:amount="updateField('amount', $event)"
        @update:currency="updateField('currency', $event)"
        @update:account-id="handleAccountChange"
        @update:second-part="updateField('secondPart', $event)"
      />

      <!-- Волосяная линия вместо карточки: сумма отделена от типа операции, но
           своей поверхности не получает. -->
      <div class="-mx-4 border-b border-border-light dark:border-border-dark" />

      <UTabs
        :model-value="formData.type"
        :items="TYPE_TABS"
        size="sm"
        @update:model-value="(v: string) => applyTypeChange(v as TransactionType)"
      />

      <!-- Частые суммы: привычная трата записывается в два нажатия -->
      <div v-if="suggestions.length" class="no-scrollbar flex gap-1.5 overflow-x-auto">
        <button
          v-for="value in suggestions"
          :key="value"
          type="button"
          class="suggestion-chip shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium tabular-nums"
          :class="
            value === formData.amount
              ? 'border-primary/40 bg-primary/10 text-primary'
              : 'border-border-light text-text-secondary-light hover:text-text-primary-light dark:border-border-dark dark:text-text-secondary-dark dark:hover:text-text-primary-dark'
          "
          @mousedown.prevent
          @click="updateField('amount', value)"
        >
          {{ formatNumberWithSpaces(String(value)) }}
        </button>
      </div>
      <FeatureHintPopover
        v-if="formData.type === 'expense' && splitHintConfig"
        :config="splitHintConfig"
        :open="showSplitHint"
        side="top"
        @dismiss="dismissSplitHint"
        @action="handleSplitHintAction"
      >
        <ExpensePanel v-bind="expensePanelProps" v-on="expensePanelHandlers" />
      </FeatureHintPopover>

      <IncomePanel
        v-else-if="formData.type === 'income'"
        :form-data="formData"
        :accounts="accounts"
        :categories="incomeCategories"
        :transactions="transactions"
        @update:form-data="emit('update:formData', $event)"
      />

      <TransferPanel
        v-else-if="formData.type === 'transfer'"
        :form-data="formData"
        :accounts="accounts"
        :user-currency="userCurrency"
        @update:form-data="emit('update:formData', $event)"
      />

      <!--
        Долг кэшируется: его поля (человек, даты, комиссия, переключатели) живут
        в собственной модели `useDebtForm`, а не в общей `formData`. Без
        `KeepAlive` случайный тап по соседнему сегменту и возврат стирали бы всё
        заполненное — до редизайна панели были смонтированы постоянно.
      -->
      <KeepAlive>
        <DebtPanel
          v-if="formData.type === 'debt'"
          :amount="formData.amount"
          :currency="formData.currency"
          :account-id="formData.accountId"
          :accounts="accounts"
          :default-account-id="defaultAccountId"
          :flush="flush"
          :prefill="debtPrefill"
          @submitted="emit('debt-submitted')"
          @update:account-id="handleAccountChange"
          @balance-effect="debtEffect = $event"
        />
      </KeepAlive>

      <!-- Комментарий и дата: два чипа вместо двух полей с подписями. Поле
           раскрывается на месте, поэтому подсказки хэштегов не двигают
           кнопку сабмита. -->
      <TransactionMetaRow
        v-if="formData.type !== 'debt' && ready !== false"
        class="form-tail"
        :description="formData.description"
        :date="formData.date"
        :placeholder="descriptionPlaceholder"
        :hashtags="filteredHashtags"
        @update:description="updateField('description', $event)"
        @update:date="updateField('date', $event)"
        @insert-hashtag="insertHashtag"
      />

      <!-- Кнопка прилипает к низу: на «Переводе» форма выше экрана, и раньше до
           сабмита приходилось доскроллить. -->
      <SubmitBar v-if="formData.type !== 'debt'" :flush="flush">
        <template #hint>
          <p
            v-if="error"
            data-testid="validation-error"
            role="alert"
            class="pb-2 text-xs text-danger"
          >
            {{ error }}
          </p>
          <p
            v-else-if="submitHint"
            class="pb-2 text-center text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
          >
            {{ submitHint }}
          </p>
        </template>

        <UButton
          type="submit"
          variant="primary"
          size="lg"
          full-width
          data-testid="submit-btn"
          :loading="isSubmitting"
          :disabled="!canSubmit"
        >
          {{ submitLabel }}
        </UButton>
      </SubmitBar>
    </div>
  </form>
</template>

<style scoped>
/* Липкий подвал с кнопкой переехал в `SubmitBar.vue`: он нужен и здесь, и
   панели долга, которая владеет собственным сабмитом. */

.suggestion-chip {
  transition:
    color 200ms ease,
    background-color 200ms ease,
    border-color 200ms ease,
    transform 200ms ease;
}
.suggestion-chip:active {
  transform: scale(0.95);
}

/* `.form-tail` (появление хвоста формы после слайда) — глобальный класс в
   `app/styles/index.css`: он нужен и здесь, и внутри `ExpensePanel`. */

@media (prefers-reduced-motion: reduce) {
  .form-root,
  .suggestion-chip {
    transition: none;
  }
}
</style>
