import { computed } from 'vue';
import { useLocalStorage } from '@vueuse/core';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';
import { CURRENT_VERSION } from './version';

/** Видел ли пользователь текущую версию. Без самих записей — его зовёт `App.vue` при старте. */
export function useChangelogSeen() {
  const lastSeenVersion = useLocalStorage<string | null>(
    STORAGE_KEYS.CHANGELOG_LAST_SEEN_VERSION,
    null,
  );

  const hasUnseenChanges = computed(() => lastSeenVersion.value !== CURRENT_VERSION);

  function markAsSeen() {
    lastSeenVersion.value = CURRENT_VERSION;
  }

  return { hasUnseenChanges, markAsSeen };
}
