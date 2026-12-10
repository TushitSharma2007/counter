import type { LiveKot, LiveOrder } from '@repo/db';
import { describe, expect, it } from 'vitest';
import { remoteSlips } from './remote-kots.ts';

const now = Date.parse('2026-12-10T10:00:00Z');
const change = {
  at: '2026-12-10T09:58:00Z',
  by: { membershipId: null, name: 'Meena' },
  reason: 'Customer changed mind',
  removed: [{ key: 'tea', name: 'Tea', qty: 1 }],
};
const kot = (id: string, more: Partial<LiveKot> = {}): LiveKot => ({
  id,
  orderId: 'o',
  deviceId: 'phone',
  deviceCode: 'T4',
  outletId: 'arc',
  businessDate: '2026-12-10',
  seq: 1,
  createdAt: '2026-12-10T09:55:00Z',
  createdBy: { membershipId: null, name: 'Meena' },
  items: [],
  version: 1,
  cancelled: false,
  changes: [],
  kitchenStatus: 'new',
  readyAt: null,
  servedAt: null,
  ...more,
});
const order = (kots: LiveKot[]): LiveOrder => ({
  id: 'o',
  outletId: 'arc',
  deviceId: 'phone',
  orderType: 'dine_in',
  table: '4',
  customerPhone: null,
  openedAt: '2026-12-10T09:55:00Z',
  openedBy: { membershipId: null, name: 'Meena' },
  status: 'open',
  rev: 1,
  billNumber: null,
  kots,
  advances: [],
  draft: null,
});

describe('remoteSlips', () => {
  it('prints new tickets from other devices once, never its own or old ones', () => {
    const live = [
      order([
        kot('new'),
        kot('mine', { deviceId: 'counter' }),
        kot('old', { createdAt: '2026-12-10T08:00:00Z' }),
        kot('gone', { cancelled: true, changes: [change] }),
      ]),
    ];
    expect(remoteSlips(live, 'counter', {}, now).map((s) => s.kot.id)).toEqual(['new']);
    expect(remoteSlips(live, 'counter', { new: 0 }, now)).toEqual([]);
  });

  it('prints what was taken off after the ticket was printed', () => {
    const live = [order([kot('a', { changes: [change] })])];
    expect(remoteSlips(live, 'counter', { a: 0 }, now)).toMatchObject([{ change }]);
    expect(remoteSlips(live, 'counter', { a: 1 }, now)).toEqual([]);
  });
});
