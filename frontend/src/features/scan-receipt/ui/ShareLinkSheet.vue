<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { UButton, UIcon, UToggle, useToast } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { pluralize } from '@/shared/lib/format/pluralize';
import { cn } from '@/shared/lib/utils';
import { useHaptics } from '@/shared/lib/haptics';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useProfile } from '@/shared/api';
import { usePaymentMethods } from '@/entities/payment-method';
import { receiptApi, type SharedReceiptPayload } from '../api/receiptApi';
import { formatChargeDisplay } from '../model/formatCharge';
import { plainAmount } from '../model/receiptText';
import type { ReceiptShareData } from '../model/renderReceiptCard';
import ChoiceChip from './ChoiceChip.vue';
import FormField from './fields/FormField.vue';
import SmoothHeight from './SmoothHeight.vue';
import { ACCENT, FIELD, FOCUS_RING, INK, LINK, MUTED, SURFACE } from './styles';

const props = defineProps<{ open: boolean; receipt: ReceiptShareData }>();

const emit = defineEmits<{
  'update:open': [value: boolean];
}>();

const { trigger } = useHaptics();
const { toast } = useToast();
const { userId } = useCurrentUser();
const { profile } = useProfile(userId);
const { paymentMethods, createPaymentMethod } = usePaymentMethods(userId);

// Выбранные сохранённые реквизиты
const selectedMethodIds = ref<Set<string>>(new Set());
// Разовые реквизиты этой ссылки (не сохраняются, если галочка выключена)
const customMethods = ref<{ label: string; value: string }[]>([]);

// Форма добавления
const addFormOpen = ref(false);
const newLabel = ref('');
const newValue = ref('');
const saveForFuture = ref(false);

// Создание ссылки
const isCreating = ref(false);
const createdUrl = ref<string | null>(null);
const createError = ref<string | null>(null);

const canShareNative = typeof navigator !== 'undefined' && !!navigator.share;

/** Реквизиты, которые уйдут в ссылку: отмеченные сохранённые и разовые. */
const pickedMethods = computed(() => [
  ...paymentMethods.value
    .filter((m) => selectedMethodIds.value.has(m.id))
    .map((m) => ({ label: m.label, value: m.value })),
  ...customMethods.value,
]);

const summary = computed(() => {
  const { storeName, totalAmount, currency, participants } = props.receipt;
  const count = participants.length;
  const people = pluralize(count, 'участника', 'участников', 'участников');
  const total = plainAmount(totalAmount, currency);
  const contents = `Доли ${count} ${people}${pickedMethods.value.length > 0 ? ' и реквизиты' : ''}`;
  return `${storeName || 'Чек'}, ${total}. ${contents}.`;
});

watch(
  () => props.open,
  (open) => {
    if (open) {
      addFormOpen.value = false;
      newLabel.value = '';
      newValue.value = '';
      saveForFuture.value = false;
      createError.value = null;
    }
  },
);

function toggleMethod(id: string) {
  const next = new Set(selectedMethodIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedMethodIds.value = next;
  trigger('selection');
}

const newMethodValid = computed(
  () => newLabel.value.trim().length > 0 && newValue.value.trim().length > 0,
);

async function addMethod() {
  if (!newMethodValid.value) return;
  const method = { label: newLabel.value.trim(), value: newValue.value.trim() };
  trigger('selection');
  if (saveForFuture.value) {
    try {
      const created = await createPaymentMethod(method);
      selectedMethodIds.value = new Set([...selectedMethodIds.value, created.id]);
    } catch {
      // Сохранить не вышло — реквизиты всё равно уйдут в ссылку разово
      customMethods.value.push(method);
      toast({ title: 'Не удалось сохранить карту', variant: 'error' });
    }
  } else {
    customMethods.value.push(method);
  }
  newLabel.value = '';
  newValue.value = '';
  saveForFuture.value = false;
  addFormOpen.value = false;
}

function removeCustomMethod(index: number) {
  customMethods.value.splice(index, 1);
  trigger('warning');
}

function buildPayload(): SharedReceiptPayload {
  const { storeName, date, currency, totalAmount, subtotal, charges, participants } = props.receipt;

  return {
    storeName,
    date,
    currency,
    totalAmount,
    subtotal,
    charges: charges
      .filter((c) => c.enabled)
      .map((c) => ({ label: c.label, display: formatChargeDisplay(c, currency) })),
    participants: participants.map((p) => ({
      name: p.name,
      color: p.color,
      isMe: p.isMe,
      total: p.total,
      paidByName: p.paidByName ?? null,
      items: p.items.map((item) => ({
        name: item.name,
        share: item.share,
        sharedWith: item.sharedWith,
        lineTotal: item.lineTotal,
      })),
    })),
    paymentMethods: pickedMethods.value,
    ownerName: profile.value?.name ?? null,
  };
}

async function createLink() {
  if (createdUrl.value || isCreating.value) return;
  isCreating.value = true;
  createError.value = null;
  try {
    const { url } = await receiptApi.share(buildPayload());
    createdUrl.value = url;
    trigger('success');
  } catch (error: unknown) {
    createError.value = error instanceof Error ? error.message : 'Не удалось создать ссылку';
    trigger('error');
  } finally {
    isCreating.value = false;
  }
}

async function copyLink() {
  if (!createdUrl.value) return;
  try {
    await navigator.clipboard.writeText(createdUrl.value);
    trigger('success');
    toast({ title: 'Ссылка скопирована' });
  } catch {
    toast({ title: 'Не удалось скопировать', variant: 'error' });
  }
}

async function shareLink() {
  if (!createdUrl.value) return;
  if (!canShareNative) {
    await copyLink();
    return;
  }
  const { storeName } = props.receipt;
  const title = storeName ? `Чек из ${storeName}` : 'Чек';
  await navigator.share({ title, url: createdUrl.value }).catch(() => {
    // Окно отправки закрыли — это не ошибка
  });
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Ссылка на чек"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <p :class="cn('mb-3 break-words', MUTED)">{{ summary }}</p>

    <template v-if="createdUrl">
      <div :class="cn('flex h-12 items-center gap-2.5 rounded-xl pl-3.5 pr-0.5', SURFACE, INK)">
        <UIcon name="link" size="sm" :class="cn('shrink-0', MUTED)" />
        <span class="min-w-0 flex-1 select-all truncate font-medium">{{ createdUrl }}</span>
        <button
          type="button"
          aria-label="Копировать ссылку"
          :class="
            cn('flex size-11 shrink-0 items-center justify-center rounded-lg', ACCENT, FOCUS_RING)
          "
          @click="copyLink"
        >
          <UIcon name="content_copy" size="sm" />
        </button>
      </div>
      <p :class="cn('mt-2 text-body-sm', MUTED)">
        Чек откроется у любого, кому переслали ссылку. Приложение ставить не нужно.
      </p>
    </template>

    <SmoothHeight v-else>
      <FormField group label="Куда переводить">
        <div class="flex flex-wrap items-center gap-2">
          <ChoiceChip
            v-for="method in paymentMethods"
            :key="method.id"
            :selected="selectedMethodIds.has(method.id)"
            @click="toggleMethod(method.id)"
          >
            {{ method.label }}
          </ChoiceChip>
          <ChoiceChip
            v-for="(method, index) in customMethods"
            :key="`custom-${index}`"
            selected
            :aria-label="`Убрать: ${method.label}`"
            @click="removeCustomMethod(index)"
          >
            {{ method.label }}
            <UIcon name="close" size="xs" />
          </ChoiceChip>
          <button
            v-if="!addFormOpen"
            type="button"
            :class="cn(LINK, 'flex items-center gap-1.5 px-1 text-sm')"
            @click="addFormOpen = true"
          >
            <UIcon name="add" size="xs" />
            Реквизиты
          </button>
        </div>
      </FormField>

      <div v-if="addFormOpen" class="mt-3 space-y-3">
        <FormField label="Название">
          <input
            v-model="newLabel"
            type="text"
            placeholder="Например, карта Humo"
            autocomplete="off"
            maxlength="50"
            :class="FIELD"
          />
        </FormField>
        <FormField label="Номер карты или телефона">
          <input
            v-model="newValue"
            type="text"
            inputmode="tel"
            placeholder="8600 0000 0000 0000"
            autocomplete="off"
            maxlength="100"
            :class="cn(FIELD, 'tabular-nums')"
            @keydown.enter.prevent="addMethod"
          />
        </FormField>
        <div :class="cn('flex min-h-11 items-center justify-between gap-3 text-sm', INK)">
          Сохранить для будущих чеков
          <UToggle
            v-model="saveForFuture"
            aria-label="Сохранить для будущих чеков"
            class="h-11 items-center"
          />
        </div>
        <p :class="cn('text-body-sm', MUTED)">Номер увидят все, у кого есть ссылка.</p>
        <UButton
          variant="secondary"
          size="xl"
          full-width
          :disabled="!newMethodValid"
          @click="addMethod"
        >
          Добавить реквизиты
        </UButton>
      </div>

      <p :class="cn('mt-3 text-body-sm', MUTED)">Без реквизитов по ссылке видны только доли.</p>
      <p
        v-if="createError"
        role="alert"
        class="mt-3 flex items-start gap-2 text-sm font-medium text-danger"
      >
        <UIcon name="error" size="sm" class="mt-px shrink-0" />
        {{ createError }}
      </p>
    </SmoothHeight>

    <template #footer>
      <UButton v-if="createdUrl" size="xl" full-width @click="shareLink">Поделиться</UButton>
      <UButton v-else size="xl" full-width :loading="isCreating" @click="createLink">
        Создать ссылку
      </UButton>
    </template>
  </UOverlay>
</template>
