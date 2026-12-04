import { computed } from 'vue';
import { CHANGELOG_ENTRIES } from './changelogData';
import { useChangelogSeen } from './useChangelogSeen';

export function useChangelog() {
  const { hasUnseenChanges, markAsSeen } = useChangelogSeen();

  const latestEntry = computed(() => CHANGELOG_ENTRIES[0]);

  const allEntries = computed(() => CHANGELOG_ENTRIES);

  return {
    hasUnseenChanges,
    latestEntry,
    allEntries,
    markAsSeen,
  };
}
