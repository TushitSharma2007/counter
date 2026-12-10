import type { RunningEntry } from './running.ts';

/** How far the kitchen is with an order, in a word. */
export function kitchenSummary(entry: RunningEntry): {
  text: string;
  tone: 'success' | 'warning' | 'neutral';
} {
  const live = entry.kots.filter((k) => !k.cancelled);
  if (live.length === 0) {
    return entry.header.scheduledFor
      ? { text: 'Advance', tone: 'warning' }
      : { text: 'Nothing sent', tone: 'neutral' };
  }
  if (live.every((k) => k.kitchenStatus === 'served')) return { text: 'Served', tone: 'success' };
  if (live.every((k) => k.kitchenStatus === 'ready' || k.kitchenStatus === 'served')) {
    return { text: 'Ready', tone: 'success' };
  }
  if (live.some((k) => k.kitchenStatus === 'preparing')) {
    return { text: 'Preparing', tone: 'warning' };
  }
  return { text: 'Sent', tone: 'neutral' };
}
