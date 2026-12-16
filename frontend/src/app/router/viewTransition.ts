import { computed, nextTick, readonly, ref, watch, type Ref } from 'vue';
import {
  isNavigationFailure,
  NavigationFailureType,
  type RouteLocationNormalized,
  type Router,
} from 'vue-router';
import {
  promiseTimeout,
  useEventListener,
  usePreferredReducedMotion,
  useTimeoutFn,
} from '@vueuse/core';
import { MAIN_NAV_ITEMS } from '@/shared/config/navigation';
import { useIsDesktop } from '@/shared/lib/platform/useIsDesktop';
import {
  captureMorph,
  collectSharedElements,
  decodeImages,
  hasSharedElement,
  playMorph,
  takeArmedSharedElement,
  waitForSharedTargets,
  type MorphCapture,
  type MorphRun,
} from '@/shared/lib/view-transition';

// Слайды и морф внутри оболочки — CSS-переходы AppShell и FLIP-слой: на iPhone они не замирают,
// пока монтируется новая страница. Десктопный кроссфейд и переходы вне оболочки — View Transitions:
// старт в `beforeResolve` (чанк уже загружен), снимок новой страницы — из `afterEach`.

export type PageTransition =
  | 'slide-forward'
  | 'slide-back'
  | 'slide-tab-forward'
  | 'slide-tab-backward'
  | 'fade'
  | 'shared'
  | 'none';

/** Переход текущей навигации; `none` — мгновенная смена. */
export const transitionName = ref<PageTransition>('none');

/** Страница едет слайдом или под морфом общего элемента, а не меняется кроссфейдом или мгновенно. */
export const isSlideOrMorph = computed(
  () => transitionName.value.startsWith('slide') || transitionName.value === 'shared',
);

/**
 * Идёт ли переход между страницами.
 *
 * Нужен тому, что не должно случаться посреди перехода: автофокусу поля (мобильная
 * клавиатура на въезде пересчитывает `h-dvh`, и экран едет вместе с ней) и
 * монтированию тяжёлых узлов — календаря, vaul-шитов, — которые съедают те же
 * кадры, в которых страница движется.
 */
export const isPageTransitioning = ref(false);

/** Защёлка «переход, в котором смонтирован вызывающий, закончился»: уход со страницы снова
 *  поднимает флаг перехода, а уже показанное не должно пропадать с уезжающего экрана. */
export function usePageTransitionDone(): Readonly<Ref<boolean>> {
  const done = ref(false);
  watch(isPageTransitioning, (transitioning) => !transitioning && (done.value = true), {
    immediate: true,
  });
  return readonly(done);
}

/** Дольше браузер не ждёт колбэк сам только при сбое; навигация не должна виснуть вместе с ним. */
const CAPTURE_TIMEOUT_MS = 1000;

/** Сколько ждать пару общего элемента на новой странице: всё это время призраки стоят на месте источников. */
const SHARED_TARGET_TIMEOUT_MS = 100;

const TAB_PATHS = MAIN_NAV_ITEMS.map((item) => item.path);

/**
 * Страховка от залипания флага: переход оборвался так, что `finished` не дошёл.
 * Иначе нижняя навигация не вернётся, а автофокус суммы не сработает никогда.
 */
const guard = useTimeoutFn(() => finishPageTransition(), 600, { immediate: false });

function beginPageTransition() {
  isPageTransitioning.value = true;
  guard.start();
}

function finishPageTransition() {
  guard.stop();
  isPageTransitioning.value = false;
}

// Системный «назад» (свайп iOS, кнопка браузера) анимирует сам браузер — наш переход был бы вторым.
let popStateAt = 0;
let popStatePending = false;
useEventListener('popstate', () => {
  popStatePending = true;
  popStateAt = Date.now();
});

/** Кнопка «назад» в приложении — с переходом, в отличие от системного жеста. */
let backRequested = false;

export function requestBackTransition(): void {
  backRequested = true;
}

let reducedMotion: ReturnType<typeof usePreferredReducedMotion> | null = null;

function prefersMotion(): boolean {
  reducedMotion ??= usePreferredReducedMotion();
  return reducedMotion.value !== 'reduce';
}

const hasViewTransitions = () => typeof document.startViewTransition === 'function';

/** Смена одного query или hash — та же страница: ни своего перехода, ни обрыва идущего. */
const isSamePage = (to: RouteLocationNormalized, from: RouteLocationNormalized) =>
  from.matched.length > 0 && to.path === from.path;

/** Страница внутри AppShell: у неё своя область `.vt-page`, навигация вокруг остаётся на месте. */
const isShellRoute = (route: RouteLocationNormalized) => route.matched.length > 1;

const isShellPair = (to: RouteLocationNormalized, from: RouteLocationNormalized) =>
  isShellRoute(to) && isShellRoute(from);

function pickTransition(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
): PageTransition {
  const inAppBack = backRequested;
  // Флаг без срока остался бы от popstate, чью навигацию guard оборвал до нас.
  const sincePopState = Date.now() - popStateAt;
  const systemBack = (popStatePending && sincePopState < 1000) || sincePopState < 100;
  backRequested = false;
  popStatePending = false;
  popStateAt = 0;

  if (!from.matched.length || !prefersMotion()) return 'none';

  if (useIsDesktop().value) {
    // Модалка-маршрут (UOverlay) анимируется сама.
    if (to.meta.desktopOverlay || from.meta.desktopOverlay || !hasViewTransitions()) return 'none';
    return systemBack && !inAppBack ? 'none' : 'fade';
  }

  // Вне оболочки слайд двигает весь экран — это умеют только View Transitions.
  if (!isShellPair(to, from) && !hasViewTransitions()) return 'none';
  if (inAppBack) return 'slide-back';
  if (systemBack) return 'none';

  const fromTab = TAB_PATHS.indexOf(from.path);
  const toTab = TAB_PATHS.indexOf(to.path);
  if (fromTab !== -1 && toTab !== -1) {
    return toTab > fromTab ? 'slide-tab-forward' : 'slide-tab-backward';
  }
  return 'slide-forward';
}

/** Последний переход с общим элементом — чтобы «назад» в приложении сыграл его в обратную сторону. */
let lastShared: { id: string; fromFullPath: string; toFullPath: string } | null = null;

function pickSharedElement(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
  armed: string | null,
): string | null {
  const pair = lastShared;
  lastShared = null;
  // Слайды бывают только на телефоне: на десктопе взведённый id просто сгорает.
  const kind = transitionName.value;
  if (!kind.startsWith('slide') || !isShellPair(to, from)) return null;

  if (armed && hasSharedElement(armed)) {
    lastShared = { id: armed, fromFullPath: from.fullPath, toFullPath: to.fullPath };
    return armed;
  }
  if (
    kind === 'slide-back' &&
    pair &&
    pair.toFullPath === from.fullPath &&
    pair.fromFullPath === to.fullPath &&
    hasSharedElement(pair.id)
  ) {
    return pair.id;
  }
  return null;
}

interface RunningTransition {
  vt: ViewTransition;
  to: RouteLocationNormalized;
  release: () => void;
}

let running: RunningTransition | null = null;

interface RunningMorph {
  to: RouteLocationNormalized;
  id: string;
  capture: MorphCapture;
  run: MorphRun | null;
}

let runningMorph: RunningMorph | null = null;

/** Отменяет морф: пока `playMorph` не запущен, слоем владеет его снимок. */
function cancelMorph(morph: RunningMorph | null = runningMorph): void {
  if (!morph) return;
  if (runningMorph === morph) runningMorph = null;
  if (morph.run) morph.run.cancel();
  else morph.capture.dispose();
}

/** Навигация, чей слайд играет AppShell на CSS: флаг перехода снимает конец въезда, а не `finished`. */
let cssSlideTo: RouteLocationNormalized | null = null;

/** Конец въезда страницы в AppShell. Въезд прошлой навигации флаг новой не трогает. */
export function finishCssSlide(): void {
  if (!cssSlideTo) return;
  cssSlideTo = null;
  finishPageTransition();
}

function settle(entry: RunningTransition) {
  if (running === entry) running = null;
  entry.release();
  const root = document.documentElement;
  delete root.dataset.pageTransition;
  delete root.dataset.pageScope;
  finishPageTransition();
}

function stop(entry: RunningTransition) {
  entry.vt.skipTransition();
  settle(entry);
}

const noop = () => {};

/** Запускает переход и возвращает промис снимка старой страницы — до него навигация не идёт дальше. */
function startPageTransition(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
  kind: PageTransition,
): Promise<unknown> {
  const root = document.documentElement;
  transitionName.value = kind;
  root.dataset.pageTransition = kind;
  root.dataset.pageScope = isShellRoute(to) && isShellRoute(from) ? 'shell' : 'document';

  let release!: () => void;
  const domUpdated = new Promise<void>((resolve) => (release = resolve));
  let captured!: () => void;
  const oldCaptured = new Promise<void>((resolve) => (captured = resolve));

  const vt = document.startViewTransition(() => {
    captured();
    return domUpdated;
  });
  const entry: RunningTransition = { vt, to, release };
  running = entry;

  // Пропуск, дубль имени (InvalidStateError), таймаут обновления — штатные исходы, а не ошибки приложения.
  vt.ready.catch(noop);
  vt.updateCallbackDone.catch(noop);
  const done = () => running === entry && settle(entry);
  vt.finished.then(done, done);

  return Promise.race([oldCaptured, promiseTimeout(CAPTURE_TIMEOUT_MS)]);
}

export function installPageTransitions(router: Router): void {
  router.beforeEach((to, from) => {
    const kind = pickTransition(to, from);
    if (isSamePage(to, from)) return;

    // Новая навигация обрывает недоигранный переход: его снимки застыли бы поверх новой страницы.
    if (running) stop(running);
    cancelMorph();
    cssSlideTo = null;
    transitionName.value = kind;
    if (kind === 'none') finishPageTransition();
    else beginPageTransition();
  });

  router.beforeResolve(async (to, from) => {
    // Забираем всегда, даже без перехода: иначе id достанется чужой навигации.
    const armed = takeArmedSharedElement();
    if (isSamePage(to, from)) return;

    const sharedId = pickSharedElement(to, from, armed);
    const kind = transitionName.value;
    if (kind === 'none') return;
    if (kind.startsWith('slide') && isShellPair(to, from)) {
      // Снимок старой страницы — до подмены DOM: иначе мерить уже нечего.
      const parts = sharedId ? collectSharedElements(sharedId) : [];
      if (sharedId && parts.length > 0) {
        transitionName.value = 'shared';
        runningMorph = { to, id: sharedId, capture: captureMorph(parts), run: null };
        return;
      }
      cssSlideTo = to;
      return;
    }
    await startPageTransition(to, from, kind);
  });

  router.afterEach(async (to, _from, failure) => {
    // Заказ «назад», не дошедший до beforeEach (дубль, отказ guard'а), не должен достаться следующей.
    // Чужая успешная или вытесненная навигация заказ не трогает: popstate «назад» ещё впереди.
    if (failure && !isNavigationFailure(failure, NavigationFailureType.cancelled)) {
      backRequested = false;
    }
    const entry = running?.to === to ? running : null;
    const morph = runningMorph?.to === to ? runningMorph : null;

    if (failure) {
      // Сорванная навигация страницу не меняет — конца въезда не будет. Дубль и вытесненная — чужие.
      if (cssSlideTo === to) cssSlideTo = null;
      if (morph) {
        cancelMorph(morph);
        finishPageTransition();
      } else if (entry) stop(entry);
      else if (isNavigationFailure(failure, NavigationFailureType.aborted)) finishPageTransition();
      return;
    }

    // Отсчёт страховки — от подтверждения навигации: между beforeEach и ним грузится чанк страницы.
    if (isPageTransitioning.value) guard.start();

    if (morph) {
      await nextTick();
      // Морф заменила новая навигация — она уже убрала его слой, играть нечего.
      if (runningMorph !== morph) return;
      const targets = await waitForSharedTargets(
        morph.id,
        morph.capture.sources,
        SHARED_TARGET_TIMEOUT_MS,
      );
      if (runningMorph !== morph) return;
      await decodeImages(targets.values());
      if (runningMorph !== morph) return;
      // Отсчёт заново: монтирование и ожидание целей съели бы страховку посреди полёта.
      if (isPageTransitioning.value) guard.start();
      const run = playMorph(morph.capture, targets);
      morph.run = run;
      await run.finished;
      // Флаг снимает только актуальный морф: новый переход живёт своим таймером.
      if (runningMorph === morph) {
        runningMorph = null;
        finishPageTransition();
      }
      return;
    }

    if (!entry) return;

    await nextTick();
    entry.release();
  });

  router.onError((error, to) => {
    if (!running && !runningMorph) finishPageTransition();
    else if (runningMorph?.to === to) {
      cancelMorph();
      finishPageTransition();
    } else if (running?.to === to) stop(running);
    // Свой обработчик гасит штатный console.error роутера — возвращаем его.
    // eslint-disable-next-line no-console
    console.error(error);
  });
}
