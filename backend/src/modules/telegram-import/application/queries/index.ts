export * from './get-link-status/get-link-status.query';
export * from './get-link-status/get-link-status.handler';
export * from './get-inbox/get-inbox.query';
export * from './get-inbox/get-inbox.handler';
export * from './get-cards/get-cards.query';
export * from './get-cards/get-cards.handler';
export * from './get-divergences/get-divergences.query';
export * from './get-divergences/get-divergences.handler';

import { GetLinkStatusHandler } from './get-link-status/get-link-status.handler';
import { GetInboxHandler } from './get-inbox/get-inbox.handler';
import { GetCardsHandler } from './get-cards/get-cards.handler';
import { GetDivergencesHandler } from './get-divergences/get-divergences.handler';

export const QueryHandlers = [
  GetLinkStatusHandler,
  GetInboxHandler,
  GetCardsHandler,
  GetDivergencesHandler,
];
