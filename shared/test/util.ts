import type { Match } from '../match.ts';
/** Throw away what the server sent, as a page that is not there would. */
export const drain = (m: Match): void => { while (m.link.client.receive(m.now)); };
