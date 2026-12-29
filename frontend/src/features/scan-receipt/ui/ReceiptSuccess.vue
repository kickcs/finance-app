<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { AccountWithBalances } from '@/entities/account';
import { InitialAvatar, UButton, UIcon } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { chargeTitle, plainAmount, receiptCaption } from '../model/receiptText';
import type { ReceiptWizard } from '../model/useReceiptWizard';
import { useReceiptShare, type ReceiptShareData } from '../model/useReceiptShare';
import ShareLinkSheet from './ShareLinkSheet.vue';
import { ACCENT, FOCUS_RING, INK, LINE, MUTED, PRESS } from './styles';

/** «Записано»: сколько, откуда списали и кто сколько должен. */
const props = defineProps<{
  wizard: ReceiptWizard;
  accounts: AccountWithBalances[];
  visible: boolean;
  doneRoute: string;
  doneLabel: string;
}>();

const emit = defineEmits<{ openLink: [] }>();

/** Окно ссылки закрывает и «назад», поэтому состоянием владеет экран чека. */
const linkOpen = defineModel<boolean>('linkOpen', { required: true });

const {
  participantSummaries,
  debtors,
  payer,
  myShareTotal,
  charges,
  chargesAmount,
  subtotal,
  totalAmount,
  currency,
  storeName,
  formData,
} = props.wizard;

const router = useRouter();
const isDesktop = useIsDesktop();

const accountName = (id: string | null | undefined) =>
  props.accounts.find((account) => account.id === id)?.name;

const amount = computed(() => (payer.value ? myShareTotal.value : totalAmount.value));

const caption = computed(() => {
  if (payer.value) return `Ваш долг: ${payer.value.name}. Трата не записана.`;
  const { date, accountId, secondPart } = formData.value;
  const receipt = `${receiptCaption(storeName.value, date)}.`;
  const account = accountName(accountId);
  if (!account) return receipt;
  const second = accountName(secondPart?.accountId);
  return second
    ? `${receipt} Списано со счетов «${account}» и «${second}».`
    : `${receipt} Списано со счёта «${account}».`;
});

const recordedDebtors = computed(() => (formData.value.createDebts ? debtors.value : []));

const chargesNote = computed(() => {
  const titles = charges.value
    .filter((charge) => charge.enabled)
    .map((charge) => {
      const title = chargeTitle(charge).toLowerCase();
      return charge.type === 'amount'
        ? `${title} ${plainAmount(charge.amount, currency.value)}`
        : title;
    });
  return titles.length > 0 ? `С учётом сборов: ${titles.join(', ')}.` : null;
});

const { isSharing, shareAsImage, shareAsText, saveToGallery } = useReceiptShare();

const shareData = computed<ReceiptShareData>(() => ({
  storeName: storeName.value,
  date: formData.value.date,
  currency: currency.value,
  totalAmount: totalAmount.value,
  subtotal: subtotal.value,
  charges: charges.value,
  chargesAmount: chargesAmount.value,
  participants: participantSummaries.value,
}));

const shareActions = [
  { icon: 'link', label: 'Ссылкой', run: () => emit('openLink') },
  { icon: 'photo_camera', label: 'Картинкой', run: () => shareAsImage(shareData.value) },
  { icon: 'share', label: 'Текстом', run: () => shareAsText(shareData.value) },
  { icon: 'download', label: 'Сохранить', run: () => saveToGallery(shareData.value) },
];
</script>

<template>
  <Transition name="success">
    <section
      v-if="visible"
      aria-live="assertive"
      data-testid="receipt-success"
      class="absolute inset-0 z-30 flex justify-center bg-background-light pt-[var(--safe-area-inset-top)] dark:bg-background-dark"
    >
      <div
        :class="
          cn(
            'flex min-h-0 w-full flex-col pb-[calc(1rem+var(--safe-area-inset-bottom))]',
            isDesktop && 'max-w-[28.75rem]',
          )
        "
      >
        <div class="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pt-7">
          <span
            class="flex size-12 items-center justify-center rounded-full bg-success/20 text-success"
          >
            <svg viewBox="0 0 24 24" class="size-6.5" fill="none" aria-hidden="true">
              <path
                class="check"
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>
          <h2 :class="cn('mt-3 text-[2.125rem] font-bold leading-tight tabular-nums', INK)">
            {{ formatCurrency(amount, currency) }}
          </h2>
          <p :class="cn('mt-1 break-words text-body', MUTED)">{{ caption }}</p>

          <template v-if="!payer">
            <h3 :class="cn('mt-5.5 text-body-sm font-medium', MUTED)">Кто сколько должен</h3>
            <ul v-if="recordedDebtors.length > 0">
              <li
                v-for="person in recordedDebtors"
                :key="person.id"
                :class="
                  cn('flex min-h-12.5 items-center gap-3 border-t first:border-t-0', LINE, INK)
                "
              >
                <InitialAvatar :name="person.name" :color="person.color" />
                <span class="min-w-0 flex-1 break-words">{{ person.name }}</span>
                <span class="font-semibold tabular-nums">
                  {{ plainAmount(person.total, currency) }}
                </span>
              </li>
            </ul>
            <p v-else :class="cn('mt-1', MUTED)">Никто ничего не должен.</p>
            <p v-if="chargesNote" :class="cn('mt-2 pb-3 text-body-sm', MUTED)">{{ chargesNote }}</p>
          </template>
        </div>

        <div :class="cn('grid grid-cols-4 gap-1 border-t px-3 py-2', LINE)">
          <button
            v-for="action in shareActions"
            :key="action.label"
            type="button"
            :disabled="isSharing"
            :class="
              cn(
                'flex min-h-15 flex-col items-center justify-center gap-1 rounded-xl text-body-sm font-medium disabled:opacity-50',
                INK,
                PRESS,
                FOCUS_RING,
              )
            "
            @click="action.run"
          >
            <UIcon :name="action.icon" size="sm" :class="ACCENT" />
            {{ action.label }}
          </button>
        </div>
        <div class="px-4">
          <UButton size="xl" full-width @click="router.replace({ name: doneRoute })">
            {{ doneLabel }}
          </UButton>
        </div>
      </div>
    </section>
  </Transition>

  <ShareLinkSheet
    v-model:open="linkOpen"
    :participant-summaries="participantSummaries"
    :charges="charges"
    :store-name="storeName"
    :total-amount="totalAmount"
    :subtotal="subtotal"
    :date="formData.date"
    :currency="currency"
  />
</template>

<style scoped>
.success-enter-active {
  transition:
    opacity 260ms ease-out,
    transform 260ms var(--ease-out-quint, ease-out);
}
.success-enter-from {
  opacity: 0;
  transform: translateY(16px);
}

.check {
  stroke-dasharray: 22;
  animation: check-draw 380ms 160ms cubic-bezier(0.65, 0, 0.35, 1) backwards;
}
@keyframes check-draw {
  from {
    stroke-dashoffset: 22;
    opacity: 0;
  }
  8% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .success-enter-active {
    transition: none;
  }
  .check {
    animation: none;
  }
}
</style>
