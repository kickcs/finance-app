import { ref } from 'vue';
import { useToast } from '@/shared/ui';
import { pluralize } from '@/shared/lib/format/pluralize';
import type { RepaymentGroup } from './debtRepayment';
import type { ImportDraft } from './importDraft';
import { importTitle } from './importLabels';
import type { RecordOutcome } from './useImportRecorder';
import type { ImportReview } from './useImportReview';

/** Запись из инбокса: одна строка или все готовые подряд, с объявлением для скринридера. */
export function useImportBatch(review: ImportReview) {
  const { toast } = useToast();
  const announcement = ref('');

  function failureReason(draft: ImportDraft): string {
    if (draft.error) return draft.error;
    return draft.isRecorded ? 'Операция записана, но импорт не закрылся.' : '';
  }

  const recordOne = (draft: ImportDraft) => announce(draft, review.record(draft, { quiet: true }));
  const repayOne = (draft: ImportDraft, group: RepaymentGroup) =>
    announce(draft, review.repay(draft, group));

  async function announce(draft: ImportDraft, recording: Promise<RecordOutcome>) {
    const outcome = await recording;
    if (outcome === 'busy') return outcome;
    const title = importTitle(draft.item);
    if (outcome === 'done') announcement.value = `Записано: ${title}`;
    else announcement.value = `${title}. ${failureReason(draft)}`;
    return outcome;
  }

  async function recordAll() {
    if (review.batch.value) return;
    const queue = [...review.ready.value];
    let recorded = 0;
    let failed = 0;
    try {
      for (const [index, draft] of queue.entries()) {
        review.batch.value = { current: index + 1, total: queue.length };
        // Пока шла очередь, операцию могли отклонить, записать отдельно, вернуть к вопросу
        // или открыть для правки.
        const isGone = review.drafts.get(draft.item.id) !== draft;
        if (isGone || draft.status !== 'idle' || review.questionOf(draft) !== null) continue;
        if (review.isBeingEdited(draft)) continue;
        const outcome = await recordOne(draft);
        if (outcome === 'done') recorded++;
        else if (outcome !== 'busy') failed++;
      }
    } finally {
      review.batch.value = null;
    }
    reportBatch(recorded, failed);
  }

  function reportBatch(recorded: number, failed: number) {
    if (recorded + failed === 0) return;
    if (failed === 0) {
      toast({
        title: `${pluralize(recorded, 'Записана', 'Записано', 'Записано')} ${recorded} ${pluralize(recorded, 'операция', 'операции', 'операций')}`,
        variant: 'success',
      });
      return;
    }
    toast({
      title:
        recorded === 0 ? 'Запись не завершена' : `Записано ${recorded} из ${recorded + failed}`,
      description: 'Причина указана в строке операции',
      variant: recorded === 0 ? 'error' : 'warning',
    });
  }

  return { announcement, failureReason, recordOne, repayOne, recordAll };
}
