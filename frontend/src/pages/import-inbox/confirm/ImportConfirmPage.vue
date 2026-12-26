<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { EmptyState, NotFoundState, SkeletonListItem } from '@/shared/ui';
import { AppHeader } from '@/widgets/header';
import { ROUTE_NAMES } from '@/app/router/routeNames';
import { useTelegramBackButton } from '@/shared/lib/telegram/useTelegramBackButton';
import type { ImportDraft } from '../model/importDraft';
import { provideImportReview } from '../model/useImportReview';
import ImportConfirmForm from './ImportConfirmForm.vue';
import { useImportQueue } from './useImportQueue';

const route = useRoute();
// Операция уже на полном экране: ответы «На свой счёт» и «Купил крипту» меняют форму на месте.
const review = provideImportReview({ openFull: () => {} });

// Закрытая операция уходит из списка раньше, чем откроется следующая, — держим её на экране,
// иначе мелькает «Импорт не найден».
const draft = computed<ImportDraft | null>((previous) => {
  const id = String(route.params.id);
  const isLeaving = previous?.item.id === id && previous.status !== 'idle';
  return review.drafts.get(id) ?? (isLeaving ? previous : null);
});

const { positionLabel, advanceAfter, goToInbox } = useImportQueue(review, draft);
useTelegramBackButton(goToInbox);
</script>

<template>
  <div
    class="relative flex h-full min-w-0 flex-col overflow-hidden bg-background-light dark:bg-background-dark"
  >
    <AppHeader title="Подтверждение" show-back class="shrink-0" @back="goToInbox">
      <template #actions>
        <span
          v-if="positionLabel"
          class="text-xs tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ positionLabel }}
        </span>
      </template>
    </AppHeader>

    <ImportConfirmForm
      v-if="draft"
      :key="draft.item.id"
      :draft="draft"
      :advance-after="advanceAfter"
    />
    <main v-else class="flex-1 overflow-y-auto px-4 pt-4">
      <EmptyState
        v-if="review.loadFailed.value"
        icon="error"
        title="Не удалось загрузить операцию"
        description="Проверьте интернет и попробуйте ещё раз."
        :action="{ label: 'Повторить', onClick: review.retryLoading }"
      />
      <SkeletonListItem v-else-if="review.isLoading.value" class="mx-auto max-w-xl" />
      <NotFoundState
        v-else
        icon="inbox"
        message="Импорт не найден"
        action-label="К инбоксу"
        :action-route="ROUTE_NAMES.IMPORT_INBOX"
      />
    </main>
  </div>
</template>
