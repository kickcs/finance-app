import { computed, inject, ref, type InjectionKey, type Ref } from 'vue';

/** На чём лежит билет: на странице он — карточка, в шторке — подложка поверх карточки шторки. */
export type TicketBackdrop = 'page' | 'sheet';

export const TICKET_BACKDROP: InjectionKey<Ref<TicketBackdrop>> = Symbol('ticket-backdrop');

/** Фон билета и цвет вырезов: вырез — это дыра, в ней виден фон под билетом. */
export const TICKET_SURFACE: Readonly<Record<TicketBackdrop, { body: string; hole: string }>> = {
  page: {
    body: 'bg-card-light shadow-sm dark:bg-card-dark',
    hole: 'bg-background-light dark:bg-background-dark',
  },
  sheet: {
    body: 'bg-background-light dark:bg-background-dark',
    hole: 'bg-card-light dark:bg-card-dark',
  },
};

/** Пилюли и чипы внутри билета должны отличаться от его фона, а фон зависит от подложки. */
const RAISED: Readonly<Record<TicketBackdrop, string>> = {
  page: 'bg-surface-light dark:bg-surface-dark',
  sheet: 'bg-card-light shadow-sm dark:bg-card-dark',
};

/** Фон «приподнятого» элемента билета; вне билета — как на странице. */
export function useTicketRaisedClass() {
  const backdrop = inject(TICKET_BACKDROP, ref<TicketBackdrop>('page'));
  return computed(() => RAISED[backdrop.value]);
}
