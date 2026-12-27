import { parentPort, workerData } from 'node:worker_threads';
import { playTrip } from './trip.ts';
const { dead, track, seed } = workerData as { dead: boolean; track: 'desert' | 'europe'; seed: number };
parentPort!.postMessage(playTrip(dead, track, seed));
