import { EventEmitter } from 'node:events';

const updates = new EventEmitter();

export function publishFloorUpdate(hackathonId: string, roundNumber: number) {
  updates.emit(hackathonId.toLowerCase(), roundNumber);
}

export function subscribeFloorUpdates(hackathonId: string, fn: (roundNumber: number) => void) {
  const key = hackathonId.toLowerCase();
  updates.on(key, fn);
  return () => updates.off(key, fn);
}
