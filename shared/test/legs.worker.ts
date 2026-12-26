// Builds some legs twice on its own thread, so 200 of them do not take a minute.
import { parentPort, workerData } from 'node:worker_threads';
import { makeLeg, type Leg, type LegKind } from '../gen/leg.ts';

export type Job = [number, number, number, LegKind, 1 | 2];
export const slots = (l: Leg) => [l.start, l.exit, l.objective, l.station, ...l.spawns, ...l.lookouts, ...l.cameras, ...l.loot, ...l.chassis];
export const print = (l: Leg) => JSON.stringify([l.hash, slots(l), l.droneRoutes, l.level.anchors, l.time, l.weather, l.mix, l.twist]);
if (parentPort) parentPort.postMessage((workerData as Job[]).map(([i, seed, node, kind, act]) => ({ i, leg: makeLeg(seed, node, kind, act), again: print(makeLeg(seed, node, kind, act)) })));
