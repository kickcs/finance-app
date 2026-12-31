import { createEventHook } from '@vueuse/core';

const hook = createEventHook();

/** Последнее, что надо успеть от имени пользователя, пока его токен ещё действует. */
export const onBeforeSignOut = hook.on;
export const runBeforeSignOut = hook.trigger;
