// The page's only way to the data: the HQ server on this PC (server/api.ts), which holds the key.
import type {
  CafeDetail,
  CafeHazri,
  HazriSave,
  HazriShops,
  CafeSheets,
  CafeSummary,
  CreateCafe,
  OutletDraft,
  PeriodInput,
  SetupLink,
  UpdateCafe,
} from '@repo/db/hq';

export class ApiError extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: {
        'x-counter-hq': '1',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('Counter HQ isn’t running. Start it again with pnpm hq.');
  }
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const message = (data as { message?: string } | null)?.message;
    throw new ApiError(message ?? 'Something went wrong.');
  }
  return data as T;
}

export const api = {
  info: () => call<{ label: string; posUrl: string }>('GET', 'info'),
  cafes: () => call<CafeSummary[]>('GET', 'cafes'),
  cafe: (id: string) => call<CafeDetail>('GET', `cafes/${id}`),
  createCafe: (input: CreateCafe) =>
    call<{ id: string; customerCode: string } & SetupLink>('POST', 'cafes', input),
  updateCafe: (id: string, input: UpdateCafe) => call<{ ok: true }>('PATCH', `cafes/${id}`, input),
  addOutlet: (id: string, input: OutletDraft) =>
    call<{ id: string }>('POST', `cafes/${id}/outlets`, input),
  savePeriod: (id: string, input: PeriodInput) =>
    call<{ id: string }>('POST', `cafes/${id}/periods`, input),
  deletePeriod: (id: string, periodId: string) =>
    call<{ ok: true }>('DELETE', `cafes/${id}/periods/${periodId}`),
  setupLink: (id: string) => call<SetupLink>('POST', `cafes/${id}/setup-link`),
  google: () => call<{ configured: boolean; email: string | null }>('GET', 'google'),
  connectGoogle: () => call<{ url: string }>('POST', 'google/connect'),
  disconnectGoogle: () => call<{ ok: true }>('POST', 'google/disconnect'),
  sheets: (id: string) => call<CafeSheets>('GET', `cafes/${id}/sheets`),
  hazri: (id: string) => call<CafeHazri>('GET', `cafes/${id}/hazri`),
  hazriShops: (id: string, key?: string) =>
    call<HazriShops>('POST', `cafes/${id}/hazri/shops`, key ? { key } : {}),
  saveHazri: (id: string, input: HazriSave) =>
    call<{ ok: true }>('PUT', `cafes/${id}/hazri`, input),
  removeHazri: (id: string) => call<{ ok: true }>('DELETE', `cafes/${id}/hazri`),
  updateSheets: (id: string) =>
    call<{ synced: number; failed: number }>('POST', `cafes/${id}/sheets`),
};
