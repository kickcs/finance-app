<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { receiptCaption } from '../model/receiptText';
import { MUTED } from './styles';

const props = defineProps<{ storeName: string | null; date: number }>();

const caption = computed(() => receiptCaption(props.storeName, props.date));
</script>

<template>
  <p :class="cn('flex justify-between gap-3 pb-2 text-body-sm', MUTED)" data-testid="sheet-meta">
    <span class="min-w-0 break-words">{{ caption }}</span>
    <span class="shrink-0 tabular-nums"><slot /></span>
  </p>
</template>
