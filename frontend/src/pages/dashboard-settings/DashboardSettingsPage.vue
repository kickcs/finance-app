<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { WidgetId, DashboardSettings } from '@/shared/api/database.types';
import { useDebounceFn } from '@vueuse/core';
import { AppHeader } from '@/widgets/header';
import { UIcon, UToggle, useToast } from '@/shared/ui';
import { useIsDesktop } from '@/shared/lib/platform';
import { MOBILE_WIDGET_IDS, MOBILE_WIDGET_LABELS } from '@/shared/config/dashboard';
import { useProfile } from '@/shared/api';
import { useAccounts } from '@/entities/account';
import { isPageTransitioning, navigateBack } from '@/app/router';
import { useDeferredDraggable } from '@/shared/lib/hooks/useDeferredDraggable';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useHaptics } from '@/shared/lib/haptics';
import { DEFAULT_WIDGET_ORDER } from './model/constants';
import WidgetSettingsRow from './ui/WidgetSettingsRow.vue';

const { toast } = useToast();
const { trigger } = useHaptics();

const { userId } = useCurrentUser();
const { profile, dashboardSettings, updateDashboardSettings } = useProfile(userId);
const { accounts } = useAccounts(userId);

// Local state for DnD
interface WidgetItem {
  id: WidgetId;
  visible: boolean;
}

const widgetList = ref<WidgetItem[]>([]);

const isDesktop = useIsDesktop();
const { draggable, ready: reorderReady } = useDeferredDraggable({
  isTransitioning: isPageTransitioning,
  enabled: () => isDesktop.value,
});
// Порядок мобильной главной фиксированный: на телефоне только её блоки и без перетаскивания.
const mobileWidgets = computed(() =>
  MOBILE_WIDGET_IDS.flatMap((id) => widgetList.value.filter((w) => w.id === id)),
);
const hiddenAccountIds = ref<Set<string>>(new Set());
const initialized = ref(false);

// Ждём профиль: инициализация из null дала бы порядок по умолчанию, и первое сохранение стёрло бы настройки.
watch(
  [profile, dashboardSettings],
  ([loaded, settings]) => {
    if (initialized.value || !loaded) return;
    const order = settings?.widget_order ?? DEFAULT_WIDGET_ORDER;
    const hidden = new Set(settings?.hidden_widgets ?? []);
    widgetList.value = order.map((id) => ({ id, visible: !hidden.has(id) }));
    hiddenAccountIds.value = new Set(settings?.hidden_account_ids ?? []);
    initialized.value = true;
  },
  { immediate: true },
);

// Auto-save logic
const debouncedSave = useDebounceFn(async () => {
  try {
    const settings: DashboardSettings = {
      widget_order: widgetList.value.map((w) => w.id),
      hidden_widgets: widgetList.value.filter((w) => !w.visible).map((w) => w.id),
      hidden_account_ids: Array.from(hiddenAccountIds.value),
    };
    await updateDashboardSettings(settings);
    trigger('success');
  } catch {
    toast({ title: 'Ошибка', description: 'Не удалось сохранить настройки', variant: 'error' });
  }
}, 500);

function onDragStart() {
  trigger('selection');
}

function onDragEnd() {
  trigger('selection');
  debouncedSave();
}

function toggleWidget(id: WidgetId) {
  trigger('selection');
  const item = widgetList.value.find((w) => w.id === id);
  if (item) {
    item.visible = !item.visible;
    debouncedSave();
  }
}

function toggleAccount(accountId: string) {
  if (!initialized.value) return;
  trigger('selection');
  if (hiddenAccountIds.value.has(accountId)) {
    hiddenAccountIds.value.delete(accountId);
  } else {
    hiddenAccountIds.value.add(accountId);
  }
  hiddenAccountIds.value = new Set(hiddenAccountIds.value);
  debouncedSave();
}

function isAccountVisible(accountId: string) {
  return !hiddenAccountIds.value.has(accountId);
}
</script>

<template>
  <div class="h-full flex flex-col relative bg-background-light dark:bg-background-dark">
    <AppHeader title="Настройка главной" show-back @back="navigateBack" />

    <main class="flex-1 overflow-y-auto px-5 pt-6 pb-28 space-y-8">
      <!-- Section 1: Widgets -->
      <section data-testid="widgets-section" class="space-y-2">
        <div class="px-1">
          <h2
            class="text-body-sm font-medium text-text-secondary-light dark:text-text-secondary-dark uppercase tracking-wide"
          >
            Виджеты на главной
          </h2>
        </div>

        <div
          class="overflow-hidden rounded-2xl border border-border-light dark:border-border-dark bg-card-light dark:bg-card-dark shadow-sm"
        >
          <template v-if="isDesktop">
            <draggable
              v-if="reorderReady"
              v-model="widgetList"
              item-key="id"
              handle=".drag-handle"
              :animation="250"
              ghost-class="opacity-40"
              @start="onDragStart"
              @end="onDragEnd"
            >
              <template #item="{ element, index }: { element: WidgetItem; index: number }">
                <WidgetSettingsRow
                  :id="element.id"
                  :visible="element.visible"
                  :last="index === widgetList.length - 1"
                  draggable
                  @toggle="toggleWidget(element.id)"
                />
              </template>
            </draggable>
            <div v-else>
              <WidgetSettingsRow
                v-for="(item, index) in widgetList"
                :id="item.id"
                :key="item.id"
                :visible="item.visible"
                :last="index === widgetList.length - 1"
                draggable
                @toggle="toggleWidget(item.id)"
              />
            </div>
          </template>
          <template v-else>
            <WidgetSettingsRow
              v-for="(item, index) in mobileWidgets"
              :id="item.id"
              :key="item.id"
              :visible="item.visible"
              :label="MOBILE_WIDGET_LABELS[item.id]"
              :last="index === mobileWidgets.length - 1"
              @toggle="toggleWidget(item.id)"
            />
          </template>
        </div>
        <p
          v-if="isDesktop"
          class="px-1 pt-1 text-xs text-text-secondary-light dark:text-text-secondary-dark"
        >
          Перетаскивайте виджеты за иконку слева для изменения порядка на главном экране.
        </p>
      </section>

      <!-- Section 2: Accounts in balance -->
      <section
        v-if="accounts && accounts.length > 0"
        data-testid="accounts-section"
        class="space-y-2"
      >
        <div class="px-1">
          <h2
            class="text-body-sm font-medium text-text-secondary-light dark:text-text-secondary-dark uppercase tracking-wide"
          >
            Участвуют в балансе
          </h2>
        </div>

        <div
          class="overflow-hidden rounded-2xl border border-border-light dark:border-border-dark bg-card-light dark:bg-card-dark shadow-sm"
        >
          <div
            v-for="(account, index) in accounts"
            :key="account.id"
            :data-testid="`account-item-${account.id}`"
            class="flex items-center gap-3 p-4 transition-colors duration-200"
            :class="{
              'border-b border-border-light dark:border-border-dark': index !== accounts.length - 1,
            }"
          >
            <!-- Account icon -->
            <div
              class="w-8 h-8 shrink-0 rounded-[10px] flex items-center justify-center"
              :style="{ backgroundColor: account.color + '1A' }"
            >
              <UIcon :name="account.icon" size="sm" :style="{ color: account.color }" />
            </div>

            <!-- Account name -->
            <span
              class="flex-1 text-left text-body font-medium text-text-primary-light dark:text-text-primary-dark truncate"
            >
              {{ account.name }}
            </span>

            <!-- Toggle -->
            <UToggle
              :model-value="isAccountVisible(account.id)"
              :aria-label="`Включить ${account.name} в баланс`"
              @update:model-value="toggleAccount(account.id)"
            />
          </div>
        </div>
        <p class="px-1 pt-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">
          Отключённые счета не входят в баланс на главной.
        </p>
      </section>
    </main>
  </div>
</template>
