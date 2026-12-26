/** Шаги мастера: съёмка и три режима одного листа. Номера лежат в черновиках — не менять. */
export const STEP = { capture: 1, items: 2, people: 3, payment: 4 } as const;
export type ReceiptStep = (typeof STEP)[keyof typeof STEP];

export type SheetMode = Exclude<keyof typeof STEP, 'capture'>;

export interface SheetModeInfo {
  label: string;
  /** Основная кнопка панели; `description` слышит диктор. */
  action: { label: string; description: string };
  next: ReceiptStep | null;
}

export const SHEET_MODES: Record<SheetMode, SheetModeInfo> = {
  items: {
    label: 'Позиции',
    action: { label: 'Дальше', description: 'Дальше: кто участвовал' },
    next: STEP.people,
  },
  people: {
    label: 'Кто',
    action: { label: 'Дальше', description: 'Дальше: оплата' },
    next: STEP.payment,
  },
  payment: {
    label: 'Оплата',
    action: { label: 'Записать', description: 'Записать чек' },
    next: null,
  },
};

export const SHEET_MODE_ORDER: SheetMode[] = ['items', 'people', 'payment'];

/** Режим листа для шага; во время съёмки под фото уже лежат «Позиции». */
export function modeOfStep(step: ReceiptStep): SheetMode {
  return SHEET_MODE_ORDER.find((mode) => STEP[mode] === step) ?? 'items';
}
