<script setup lang="ts">
import { computed } from 'vue';
import { formatDate } from '@/shared/lib/format/date';
import type { ReceiptWizard } from '../model/useReceiptWizard';
import { useReceiptShare, type ReceiptShareData } from '../model/useReceiptShare';
import ShareLinkSheet from './ShareLinkSheet.vue';
import SuccessOverlay from './SuccessOverlay.vue';

const props = defineProps<{
  wizard: ReceiptWizard;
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
  charges,
  chargesAmount,
  subtotal,
  totalAmount,
  currency,
  storeName,
  formData,
} = props.wizard;

const enabledCharges = computed(() => charges.value.filter((c) => c.enabled));
const hasCharges = computed(() => enabledCharges.value.length > 0 && chargesAmount.value > 0);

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
  { icon: 'photo_camera', label: 'Картинкой', action: () => shareAsImage(shareData.value) },
  { icon: 'share', label: 'Текстом', action: () => shareAsText(shareData.value) },
  { icon: 'download', label: 'Сохранить', action: () => saveToGallery(shareData.value) },
];
</script>

<template>
  <SuccessOverlay
    :is-success="visible"
    :total-amount="totalAmount"
    :currency="currency"
    :store-name="storeName"
    :display-date="formatDate(formData.date)"
    :owers="debtors"
    :has-charges="hasCharges"
    :enabled-charges="enabledCharges"
    :is-sharing="isSharing"
    :share-actions="shareActions"
    :done-route="doneRoute"
    :done-label="doneLabel"
    @share-link="emit('openLink')"
  />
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
