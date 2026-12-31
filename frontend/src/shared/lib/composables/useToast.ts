import { computed, ref, shallowRef } from 'vue';
import { trigger } from '../haptics';
import { detachedTimeout } from './detachedTimeout';

export type ToastVariant = 'default' | 'success' | 'error' | 'warning' | 'undo' | 'pending';

export interface ToastAction {
  label: string;
  /** Пока промис не завершён, кольцо крутится. `false` — не вышло, причину показывает вызывающий. */
  onClick: () => unknown;
  /** Чем сменить тост после удачного действия. Без него тост просто уходит. */
  doneTitle?: string;
}

/** Что стоит внутри кольца и какого оно цвета; по умолчанию — по варианту. */
export interface ToastMark {
  label?: string;
  icon?: string;
  color?: string;
}

/** Остаток счёта до и после операции — раскрывается тапом. */
export interface ToastBalance {
  account: string;
  before: string;
  after: string;
}

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  action?: ToastAction;
  /** Свой срок нужен, только если за ним стоит настоящее окно отмены; иначе решает `defaultDuration`. */
  duration?: number;
  mark?: ToastMark;
  balance?: ToastBalance;
  /** Операция: подряд идущие складываются в одну плашку, отменить можно каждую. */
  series?: boolean;
  /** Срок держит вызывающий своим таймером, поэтому наведение и раскрытие его не останавливают. */
  fixed?: boolean;
}

export interface ToastEntry extends ToastOptions {
  id: string;
  variant: ToastVariant;
  duration: number;
  /** Растёт при каждом взводе часов — по нему кольцо начинает раскручиваться заново. */
  armed: number;
  /** Действие нажато, ответа ещё нет. */
  busy: boolean;
}

export interface ToastHandle {
  id: string;
  dismiss: () => void;
  update: (patch: Partial<ToastOptions>) => void;
}

const DONE_DURATION = 1500;
/** Столько плохая новость держится на экране, прежде чем её сможет сменить свежий тост. */
const READ_MS = 1500;

/** Ошибка с «Повторить» ждёт решения, остальное уходит само. */
function defaultDuration({ variant, action, description }: ToastOptions): number {
  if (variant === 'pending') return Infinity;
  if (action) return variant === 'error' ? Infinity : 6000;
  if (variant === 'error' || variant === 'warning') return 6000;
  return description ? 4000 : 2500;
}

interface Clock {
  left: number;
  since: number | null;
  stop?: () => void;
}

// Свежий — первый, он и на экране. Остальные ждут под ним, и их часы стоят.
const toasts = shallowRef<ToastEntry[]>([]);
const isPaused = ref(false);
const clocks = new Map<string, Clock>();
// Тостер приезжает отдельным чанком: до него часы стоят, иначе ранний тост истёк бы невидимым.
let isAttached = false;
let lastId = 0;
// Растёт на `dismissAll`: ответ на запрос прежнего пользователя уже ничего не покажет.
let generation = 0;

const find = (id: string) => toasts.value.find((t) => t.id === id);

function replace(entry: ToastEntry) {
  toasts.value = toasts.value.map((t) => (t.id === entry.id ? entry : t));
}

function stopClock(id: string) {
  const clock = clocks.get(id);
  if (!clock || clock.since === null) return;
  clock.stop?.();
  clock.left -= Date.now() - clock.since;
  clock.since = null;
}

function startClock(entry: ToastEntry) {
  const clock = clocks.get(entry.id);
  if (!clock || clock.since !== null || !Number.isFinite(clock.left)) return;
  clock.since = Date.now();
  clock.stop = detachedTimeout(() => dismiss(entry.id), clock.left);
}

const isOperation = (t: ToastEntry) => !!t.series && t.variant !== 'error';

/** На экране верхний тост, а если это операция — то и вся её серия. */
function isOnScreen(entry: ToastEntry): boolean {
  const top = toasts.value[0];
  return !!top && (top.id === entry.id || (isOperation(top) && isOperation(entry)));
}

function isHeld(entry: ToastEntry): boolean {
  if (!isAttached || entry.busy) return true;
  if (!entry.fixed && (isPaused.value || !isOnScreen(entry))) return true;
  // Пока серия дописывается, прежние операции ждут: их срок начнётся заново вместе с новой.
  return !!entry.series && toasts.value.some((t) => t.series && t.variant === 'pending');
}

function syncClocks() {
  for (const t of toasts.value) {
    if (isHeld(t)) stopClock(t.id);
    else startClock(t);
  }
}

function arm(entry: ToastEntry) {
  stopClock(entry.id);
  clocks.set(entry.id, { left: entry.duration, since: null });
  replace({ ...entry, armed: entry.armed + 1 });
}

function dismiss(id: string) {
  stopClock(id);
  clocks.delete(id);
  toasts.value = toasts.value.filter((t) => t.id !== id);
  syncClocks();
}

function dismissAll() {
  generation++;
  for (const { id } of toasts.value) dismiss(id);
}

function triggerHaptics(variant: ToastVariant) {
  if (variant === 'pending') return;
  if (variant === 'success' || variant === 'error' || variant === 'warning') trigger(variant);
  else trigger('selection');
}

function toEntry(id: string, options: ToastOptions, armed = 0): ToastEntry {
  return {
    ...options,
    id,
    variant: options.variant ?? 'default',
    duration: options.duration ?? defaultDuration(options),
    armed,
    busy: false,
  };
}

/** Без кнопки тост ничего не держит, и следующий его сменяет; плохую новость — только прочитанную. */
function canBeReplaced(t: ToastEntry, by: ToastEntry): boolean {
  if (t.id === by.id || t.action || t.variant === 'pending') return false;
  if (t.variant !== 'error' && t.variant !== 'warning') return true;
  return by.variant !== 'pending' && elapsedOf(t) >= READ_MS;
}

function show(id: string, options: ToastOptions) {
  const entry = toEntry(id, options);
  toasts.value = [entry, ...toasts.value];
  replaceAndArm(entry);
}

/** Сменить отжившие тосты и взвести часы. Новая операция продлевает и прежние в серии. */
function replaceAndArm(entry: ToastEntry) {
  for (const t of toasts.value) if (canBeReplaced(t, entry)) dismiss(t.id);
  arm(entry);
  if (entry.series && entry.variant === 'success') {
    for (const t of toasts.value) {
      if (t.id !== entry.id && t.series && t.variant === 'success' && !t.busy) arm(t);
    }
  }
  if (entry.series && entry.variant === 'error') dropBalances(entry.id);
  syncClocks();
}

/** Операция выпала из серии — остаток «до и после» у соседних уже неверный. */
function dropBalances(exceptId: string) {
  toasts.value = toasts.value.map((t) =>
    t.balance && t.id !== exceptId ? { ...t, balance: undefined } : t,
  );
}

function apply(id: string, given: ToastOptions) {
  const existing = find(id);
  // За этой записью следили: её провал не уйдёт сам, даже если повторить предлагает экран.
  const options = given.variant === 'error' ? { duration: Infinity, ...given } : given;
  if (!existing) {
    // Плашку «записываем» успели смахнуть — о провале всё равно надо сказать.
    if (options.variant === 'error') {
      triggerHaptics('error');
      show(id, options);
    }
    return;
  }
  const entry = toEntry(id, options, existing.armed);
  if (entry.variant !== existing.variant) triggerHaptics(entry.variant);
  if (entry.variant === 'error') {
    toasts.value = [entry, ...toasts.value.filter((t) => t.id !== id)];
  } else {
    replace(entry);
  }
  replaceAndArm(entry);
}

function createToast(initial: ToastOptions): ToastHandle {
  const id = String(++lastId);
  const born = generation;
  let options = initial;
  triggerHaptics(options.variant ?? 'default');
  show(id, options);
  return {
    id,
    dismiss: () => dismiss(id),
    update: (patch) => {
      if (born !== generation) return;
      options = { ...options, balance: find(id)?.balance, ...patch };
      apply(id, options);
    },
  };
}

export function useToast() {
  return {
    toasts: computed(() => toasts.value),
    toast: createToast,
    dismiss,
    dismissAll,
  };
}

async function runAction(id: string) {
  const entry = find(id);
  if (!entry?.action || entry.busy) return;

  const busy = { ...entry, busy: true };
  replace(busy);
  syncClocks();
  let isDone: boolean;
  try {
    isDone = (await entry.action.onClick()) !== false;
  } catch (e) {
    console.error('Toast action failed:', e);
    isDone = false;
  }

  if (isDone && entry.series && entry.variant === 'success') dropBalances(id);
  // Действие само обновило тост («Повторить» снова пишет) — он уже живёт дальше.
  if (!find(id)?.busy) return;
  const { doneTitle } = entry.action;
  // Под отменённой операцией открывается предыдущая — это и есть ответ.
  const hasPrevious = isOperation(entry) && toasts.value.some((t) => isOperation(t) && t.id !== id);
  if (!isDone || !doneTitle || hasPrevious) {
    dismiss(id);
    return;
  }
  const { mark } = entry;
  apply(id, { title: doneTitle, variant: 'undo', mark, duration: DONE_DURATION });
}

function setPaused(value: boolean) {
  if (isPaused.value === value) return;
  isPaused.value = value;
  syncClocks();
}

function setAttached(value: boolean) {
  isAttached = value;
  syncClocks();
}

/** Сколько срока уже прошло: кольцо, вернувшееся из-под другого тоста, продолжает с этого места. */
function elapsedOf(entry: ToastEntry): number {
  const clock = clocks.get(entry.id);
  if (!clock || !Number.isFinite(entry.duration)) return 0;
  const running = clock.since === null ? 0 : Date.now() - clock.since;
  return Math.min(entry.duration, entry.duration - clock.left + running);
}

/** Сторона экрана: показ, часы и действия. Нужна только тостеру. */
export function useToastStack() {
  return {
    toasts: computed(() => toasts.value),
    current: computed<ToastEntry | undefined>(() => toasts.value[0]),
    series: computed(() => toasts.value.filter(isOperation)),
    isHeld,
    setPaused,
    setAttached,
    runAction,
    dismiss,
    elapsedOf,
  };
}
