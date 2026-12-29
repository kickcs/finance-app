<script setup lang="ts">
import { UButton } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import type { LastParty } from '../../model/useLastParty';
import LastPartyCard from '../LastPartyCard.vue';
import { INK, MUTED } from '../styles';

defineProps<{ lastParty: LastParty | null }>();
const emit = defineEmits<{ manage: []; restore: [] }>();
</script>

<template>
  <div class="pt-7">
    <h2 :class="cn('text-h3 font-semibold', INK)">Кто был с вами?</h2>
    <p :class="cn('mb-4.5 mt-1.5', MUTED)">Добавьте людей, потом отметьте, кто что ел.</p>
    <LastPartyCard
      v-if="lastParty?.members?.length"
      class="mb-2"
      :party="lastParty"
      @restore="emit('restore')"
    />
    <UButton size="xl" full-width @click="emit('manage')">Выбрать участников</UButton>
  </div>
</template>
