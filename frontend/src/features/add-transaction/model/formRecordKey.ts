import { inject, provide, ref, type InjectionKey } from 'vue';
import type { RecordKey } from '@/shared/api/recordOnce';

const FORM_RECORD_KEY: InjectionKey<RecordKey> = Symbol('form-record-key');

/** Один ключ на форму: долг с панели и операция с экрана — одна и та же запись денег. */
export function provideFormRecordKey(): RecordKey {
  const key: RecordKey = ref(null);
  provide(FORM_RECORD_KEY, key);
  return key;
}

export function useFormRecordKey(): RecordKey {
  return inject(FORM_RECORD_KEY, () => ref(null), true);
}
