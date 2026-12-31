import { watch, type Ref, ref } from 'vue';
import { useRegisterSW } from 'virtual:pwa-register/vue';
import { onBeforeSignOut } from '@/shared/api/signOutHook';
import { useToast } from './useToast';

const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000; // 1 hour

// Singleton state — SW registration happens once in App.vue
const needRefresh: Ref<boolean> = ref(false);
const updateServiceWorker = ref<(reloadPage?: boolean) => Promise<void>>();
let swRegistration: ServiceWorkerRegistration | undefined;

let initialized = false;

/** Предлагаем обновиться один раз за сессию пользователя. */
let toastShown = false;

export function usePwaUpdate() {
  if (!initialized) {
    const sw = useRegisterSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        swRegistration = registration;
        setInterval(() => {
          registration.update();
        }, UPDATE_CHECK_INTERVAL);
      },
    });
    // Sync singleton refs with SW state
    watch(sw.needRefresh, (v) => (needRefresh.value = v), { immediate: true });
    updateServiceWorker.value = sw.updateServiceWorker;
    // Выход убирает все тосты, и этот тоже: следующему пользователю его надо показать снова.
    onBeforeSignOut(() => {
      toastShown = false;
    });
    initialized = true;
  }

  async function checkForUpdate(): Promise<boolean> {
    if (needRefresh.value) {
      await updateServiceWorker.value?.(true);
      return true;
    }
    await swRegistration?.update();
    // Give SW a moment to detect the new version
    await new Promise((r) => setTimeout(r, 1000));
    if (needRefresh.value) {
      await updateServiceWorker.value?.(true);
      return true;
    }
    return false;
  }

  return {
    needRefresh,
    updateServiceWorker: updateServiceWorker.value!,
    checkForUpdate,
  };
}

/** Show update toast when available — call from dashboard page */
export function usePwaUpdateToast() {
  const { needRefresh: swNeedRefresh, updateServiceWorker: swUpdate } = usePwaUpdate();
  const { toast } = useToast();

  const showToast = () => {
    if (toastShown) return;
    toastShown = true;
    toast({
      title: 'Новая версия',
      description: 'Уже загружена',
      duration: Infinity,
      mark: { icon: 'download' },
      action: {
        label: 'Обновить',
        onClick: () => swUpdate(true),
      },
    });
  };

  watch(
    swNeedRefresh,
    (isNeeded) => {
      if (isNeeded) showToast();
    },
    { immediate: true },
  );
}
