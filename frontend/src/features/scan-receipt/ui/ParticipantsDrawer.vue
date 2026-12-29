<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useTimeoutFn } from '@vueuse/core';
import { InitialAvatar, UButton, UIcon, UInput, useToast } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { usePeople, personKey } from '@/entities/person';
import { useHaptics } from '@/shared/lib/haptics';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { ME_NAME, paidByCaption, personName } from '../model/personName';
import { countItems } from '../model/receiptText';
import type { Participant } from '../model/types';
import type { LastParty } from '../model/useLastParty';
import LastPartyCard from './LastPartyCard.vue';
import TickMark from './TickMark.vue';
import { ACCENT, CHIP, CHIP_OFF, CHIP_ON, FOCUS_RING, INK, LINK, MUTED, ROW_COVER } from './styles';

/** Участники чека одним списком: нажатие на строку добавляет человека или убирает. */
const props = defineProps<{
  open: boolean;
  participants: Participant[];
  /** Сколько позиций назначено участнику — для подтверждения удаления */
  assignedCounts: Record<string, number>;
  lastParty: LastParty | null;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  add: [name: string, isMe: boolean];
  remove: [id: string];
  setPaidBy: [id: string, paidById: string | null];
  restoreLastParty: [];
}>();

/** Ключ строки «Вы»: имя может совпасть с контактом, идентичность — нет. */
const ME_ROW_KEY = '__me__';

interface PersonRow {
  key: string;
  name: string;
  color: string;
  /** Участник чека с этим именем, если он уже добавлен. */
  participant: Participant | null;
  isMe: boolean;
  /** Есть ли человек в контактах — иначе предлагаем сохранить. */
  inContacts: boolean;
}

const { trigger } = useHaptics();
const { toast } = useToast();
const isDesktop = useIsDesktop();
const { userId } = useCurrentUser();
const { people, isLoading, createPerson } = usePeople(userId);

const searchQuery = ref('');
const searchInput = useTemplateRef('searchInput');

/** Раскрытый выбор «кто платит» (id участника) */
const expandedPayerId = ref<string | null>(null);

/** Удаление в два нажатия: первое спрашивает на самой строке */
const confirmingRemoveId = ref<string | null>(null);
const { start: scheduleConfirmReset, stop: cancelConfirmReset } = useTimeoutFn(
  () => (confirmingRemoveId.value = null),
  2500,
  { immediate: false },
);

/** Имена, для которых createPerson ещё в полёте */
const savingKeys = ref<Set<string>>(new Set());

/** Кто был в чеке при открытии: пока шторка открыта, строки не прыгают между разделами. */
const pinnedKeys = ref<string[]>([]);

const contacts = computed(() =>
  [...people.value]
    // Контакт с именем «Я» уже покрыт строкой «Вы»
    .filter((person) => personKey(person.name) !== personKey(ME_NAME))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
);
const contactKeys = computed(() => new Set(contacts.value.map((c) => personKey(c.name))));

/** Строку контакта занимает первый одноимённый участник, тёзки получают свои строки. */
const participantByKey = computed(() => {
  const map = new Map<string, Participant>();
  for (const person of props.participants) {
    const key = personKey(person.name);
    if (!person.isMe && !map.has(key)) map.set(key, person);
  }
  return map;
});

function rowKeyOf(person: Participant): string {
  if (person.isMe) return ME_ROW_KEY;
  const key = personKey(person.name);
  const ownsContactRow = contactKeys.value.has(key) && participantByKey.value.get(key) === person;
  return ownsContactRow ? key : `participant:${person.id}`;
}

function participantRow(participant: Participant): PersonRow {
  return {
    key: rowKeyOf(participant),
    name: personName(participant),
    color: participant.color,
    participant,
    isMe: participant.isMe,
    inContacts: participant.isMe || contactKeys.value.has(personKey(participant.name)),
  };
}

const rows = computed<PersonRow[]>(() => {
  const inReceipt = props.participants.map(participantRow);
  const taken = new Set(inReceipt.map((row) => row.key));
  const free = contacts.value.map((contact) => ({
    key: personKey(contact.name),
    name: contact.name,
    color: contact.color,
    participant: null,
    isMe: false,
    inContacts: true,
  }));
  const me = {
    key: ME_ROW_KEY,
    name: personName({ name: ME_NAME, isMe: true }),
    color: 'var(--color-primary)',
    participant: null,
    isMe: true,
    inContacts: true,
  };
  return [...inReceipt, ...[me, ...free].filter((row) => !taken.has(row.key))];
});

const query = computed(() => searchQuery.value.trim());

/** Свою строку находят и «Я», и «Вы». */
const searchNames = (row: PersonRow) => (row.isMe ? [row.name, ME_NAME] : [row.name]);

const filteredRows = computed(() => {
  const needle = query.value.toLowerCase();
  if (!needle) return rows.value;
  return rows.value.filter((row) =>
    searchNames(row).some((name) => name.toLowerCase().includes(needle)),
  );
});

const sections = computed(() => {
  const pinned = new Map(pinnedKeys.value.map((key, index) => [key, index]));
  const order = (row: PersonRow) => pinned.get(row.key) ?? pinned.size;
  const isPinned = (row: PersonRow) => pinned.has(row.key) || !row.inContacts;
  const byName = (a: PersonRow, b: PersonRow) =>
    Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name, 'ru');
  return [
    {
      title: 'В чеке',
      rows: filteredRows.value.filter(isPinned).sort((a, b) => order(a) - order(b)),
    },
    { title: 'Контакты', rows: filteredRows.value.filter((row) => !isPinned(row)).sort(byName) },
  ].filter((section) => section.rows.length > 0);
});

/** Имени нет ни среди участников, ни среди контактов — предлагаем завести. */
const canCreate = computed(() => {
  if (!query.value) return false;
  const key = personKey(query.value);
  return !rows.value.some((row) => searchNames(row).some((name) => personKey(name) === key));
});

const doneLabel = computed(() =>
  props.participants.length > 0 ? `Готово, ${props.participants.length}` : 'Готово',
);

watch(
  () => props.open,
  async (isOpen) => {
    cancelConfirmReset();
    if (!isOpen) return;
    searchQuery.value = '';
    expandedPayerId.value = null;
    confirmingRemoveId.value = null;
    pinnedKeys.value = props.participants.map(rowKeyOf);
    await nextTick();
    // На телефоне клавиатура сразу закрыла бы половину списка
    if (props.open && isDesktop.value) searchInput.value?.focus();
  },
  { immediate: true },
);

const assignedCount = (participant: Participant) => props.assignedCounts[participant.id] ?? 0;

function rowCaption(participant: Participant): string {
  const count = assignedCount(participant);
  return count > 0 ? countItems(count) : 'без позиций';
}

function rowLabel({ name, participant }: PersonRow): string {
  if (!participant) return `Добавить: ${name}`;
  const isConfirming = confirmingRemoveId.value === participant.id;
  return isConfirming ? `Точно убрать: ${name}` : `Убрать: ${name}`;
}

function payerCaption(participant: Participant): string {
  const payer = props.participants.find((person) => person.id === participant.paidById);
  if (payer) return paidByCaption(payer);
  return participant.isMe ? 'платите сами' : 'платит сам';
}

/** Платить за другого может только тот, кто платит сам за себя. */
function payerOptions(participant: Participant) {
  return [
    { id: null, name: participant.isMe ? 'Сами' : 'Сам' },
    ...props.participants
      .filter((person) => person.id !== participant.id && !person.paidById)
      .map((person) => ({ id: person.id, name: personName(person) })),
  ];
}

function togglePayerOptions(id: string) {
  expandedPayerId.value = expandedPayerId.value === id ? null : id;
  trigger('selection');
}

function choosePayer(participantId: string, paidById: string | null) {
  emit('setPaidBy', participantId, paidById);
  expandedPayerId.value = null;
}

function requestRemove(participant: Participant) {
  const isConfirmed = confirmingRemoveId.value === participant.id;
  // Без позиций терять нечего, подтверждение не нужно
  if (isConfirmed || assignedCount(participant) === 0) {
    cancelConfirmReset();
    confirmingRemoveId.value = null;
    emit('remove', participant.id);
    return;
  }
  trigger('warning');
  confirmingRemoveId.value = participant.id;
  scheduleConfirmReset();
}

function toggleRow(row: PersonRow) {
  if (row.participant) requestRemove(row.participant);
  else emit('add', row.isMe ? ME_NAME : row.name, row.isMe);
}

function handleCreate() {
  emit('add', query.value, false);
  searchQuery.value = '';
  // Компанию обычно набирают подряд, поэтому фокус остаётся в поиске
  nextTick(() => searchInput.value?.focus());
}

/** Enter добавляет первое совпадение или заводит новое имя; в пустом поиске он молчит. */
function handleSearchEnter() {
  if (!query.value) return;
  const first = sections.value[0]?.rows[0];
  if (first && !first.participant) {
    toggleRow(first);
    searchQuery.value = '';
    return;
  }
  if (canCreate.value) handleCreate();
}

async function saveToContacts(row: PersonRow) {
  if (row.inContacts || savingKeys.value.has(row.key)) return;
  // Строка сменит ключ на ключ контакта, но должна остаться в разделе «В чеке»
  const at = pinnedKeys.value.indexOf(row.key);
  pinnedKeys.value.splice(at === -1 ? pinnedKeys.value.length : at, 0, personKey(row.name));
  savingKeys.value.add(row.key);
  try {
    await createPerson({ name: row.name, color: row.color });
    trigger('success');
  } catch {
    trigger('error');
    toast({ title: 'Не удалось сохранить в контакты', variant: 'error' });
  } finally {
    savingKeys.value.delete(row.key);
  }
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Участники"
    desktop="panel"
    fill
    @update:model-value="emit('update:open', $event)"
  >
    <template #action>
      <UButton size="lg" data-testid="participants-done" @click="emit('update:open', false)">
        {{ doneLabel }}
      </UButton>
    </template>

    <!-- Поиск липнет к верху: список длинный, а искать приходится в нём же -->
    <div class="sticky -top-4 z-10 -mx-5 -mt-4 bg-card-light px-5 pb-2 pt-4 dark:bg-card-dark">
      <UInput
        ref="searchInput"
        v-model="searchQuery"
        variant="search"
        placeholder="Поиск или новое имя"
        aria-label="Поиск или новое имя"
        data-testid="participants-search"
        @keydown.enter.prevent="handleSearchEnter"
      />
    </div>

    <div v-if="canCreate" class="relative flex min-h-13 items-center gap-2.5">
      <button
        type="button"
        data-testid="participant-create"
        :aria-label="`Добавить: ${query}`"
        :class="ROW_COVER"
        @click="handleCreate"
      />
      <span
        :class="
          cn(
            'pointer-events-none flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15',
            ACCENT,
          )
        "
      >
        <UIcon name="add" size="sm" />
      </span>
      <span :class="cn('pointer-events-none min-w-0 flex-1 break-words font-medium', INK)">
        Добавить «{{ query }}»
      </span>
    </div>

    <div v-if="participants.length === 0 && !query" class="pt-1">
      <p :class="cn('mb-3', MUTED)">Нажмите на имя, чтобы добавить человека в чек.</p>
      <LastPartyCard
        v-if="lastParty?.members?.length"
        :party="lastParty"
        @restore="emit('restoreLastParty')"
      />
    </div>

    <section v-for="section in sections" :key="section.title">
      <h3 :class="cn('pb-0.5 pt-2.5 text-body-sm font-medium', MUTED)">{{ section.title }}</h3>
      <ul>
        <li v-for="row in section.rows" :key="row.key">
          <div class="relative flex min-h-13 items-center gap-2.5">
            <button
              type="button"
              data-testid="participant-row"
              :aria-pressed="!!row.participant"
              :aria-label="rowLabel(row)"
              :class="ROW_COVER"
              @click="toggleRow(row)"
            />
            <InitialAvatar
              class="pointer-events-none relative"
              :name="row.name"
              :color="row.color"
              :translucent="!row.participant"
            />
            <span
              :class="
                cn(
                  'pointer-events-none relative min-w-0 flex-1 break-words font-medium leading-tight',
                  INK,
                )
              "
            >
              {{ row.name }}
              <small
                v-if="row.participant"
                :class="cn('block truncate text-body-sm font-normal', MUTED)"
              >
                {{ rowCaption(row.participant) }}
              </small>
            </span>
            <span
              v-if="row.participant && confirmingRemoveId === row.participant.id"
              class="pointer-events-none relative rounded-lg bg-danger px-2.5 py-1 text-body-sm font-semibold text-white"
            >
              Убрать?
            </span>
            <button
              v-else-if="row.participant && participants.length > 1"
              type="button"
              data-testid="payer-toggle"
              :aria-expanded="expandedPayerId === row.participant.id"
              :aria-label="`Кто платит за: ${row.name}`"
              :class="
                cn(
                  'relative flex min-h-11 max-w-32 items-center gap-0.5 rounded-md text-body-sm',
                  FOCUS_RING,
                  row.participant.paidById ? ['font-medium', ACCENT] : MUTED,
                )
              "
              @click="togglePayerOptions(row.participant.id)"
            >
              <span class="truncate">{{ payerCaption(row.participant) }}</span>
              <UIcon
                name="expand_more"
                size="xs"
                :class="
                  cn(
                    'shrink-0 transition-transform motion-reduce:transition-none',
                    expandedPayerId === row.participant.id && 'rotate-180',
                  )
                "
              />
            </button>
            <TickMark
              v-if="row.participant"
              class="pointer-events-none relative"
              on
              :color="row.color"
            />
            <UIcon
              v-else
              name="add"
              size="sm"
              :class="cn('pointer-events-none relative shrink-0', MUTED)"
            />
          </div>

          <button
            v-if="!row.inContacts"
            type="button"
            data-testid="save-to-contacts"
            :aria-label="`Сохранить в контакты: ${row.name}`"
            :disabled="savingKeys.has(row.key)"
            :class="cn(LINK, '-mt-1.5 ml-10.5 flex items-center gap-1 text-sm disabled:opacity-50')"
            @click="saveToContacts(row)"
          >
            <UIcon name="add" size="xs" />
            Сохранить в контакты
          </button>

          <div
            v-if="row.participant && expandedPayerId === row.participant.id"
            role="group"
            :aria-label="`Кто платит за: ${row.name}`"
            class="payer-options no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto pb-2 pl-15.5 pr-5"
          >
            <button
              v-for="option in payerOptions(row.participant)"
              :key="option.id ?? 'self'"
              type="button"
              data-testid="payer-option"
              :aria-pressed="row.participant.paidById === option.id"
              :class="cn(CHIP, row.participant.paidById === option.id ? CHIP_ON : CHIP_OFF)"
              @click="choosePayer(row.participant.id, option.id)"
            >
              {{ option.name }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <p v-if="sections.length === 0 && !canCreate" :class="cn('py-8 text-center text-sm', MUTED)">
      {{ isLoading ? 'Загружаем контакты…' : 'Никого не нашлось' }}
    </p>
  </UOverlay>
</template>

<style scoped>
.payer-options {
  animation: payer-options-in 200ms var(--ease-out-quint, ease-out);
}
@keyframes payer-options-in {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .payer-options {
    animation: none;
  }
}
</style>
