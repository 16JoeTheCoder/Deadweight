// The local server on its own thread: its clock keeps running while the page draws, and in a hidden tab.
import { HostLoop, type ToHost } from '@shared/match';
import { loadPack } from './pack';

void loadPack();

const self_ = self as unknown as { postMessage(m: unknown, t: Transferable[]): void; onmessage: ((e: MessageEvent<ToHost>) => void) | null };
const loop = new HostLoop((m, transfer) => self_.postMessage(m, transfer), () => performance.now());
self_.onmessage = (e) => loop.receive(e.data);
setInterval(() => loop.wake(), 4);
