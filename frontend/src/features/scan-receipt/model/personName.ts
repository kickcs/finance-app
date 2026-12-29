import type { Participant } from './types';

/** Участник «это я» хранится под этим именем, в списках он «Вы». */
export const ME_NAME = 'Я';

export function personName(person: { name: string; isMe: boolean }): string {
  return person.isMe ? 'Вы' : person.name;
}

/** «платит Роберт», а если платит владелец счёта — «платите вы». */
export function paidByCaption(payer: { name: string; isMe: boolean }): string {
  return payer.isMe ? 'платите вы' : `платит ${payer.name}`;
}

/** Кто ещё мог заплатить по чеку: не «Я» и только те, кто платит сам за себя. */
export function otherPayers(participants: Participant[]): Participant[] {
  return participants.filter((person) => !person.isMe && !person.paidById);
}
