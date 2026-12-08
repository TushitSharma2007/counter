import { describe, expect, it } from 'vitest';
import {
  accessToken,
  asText,
  base64url,
  parseServiceAccount,
  serviceAccountJwt,
  SheetExport,
  sheetsClient,
  sheetTabs,
  spreadsheetIdFrom,
  syncSheet,
  tabRange,
  TAB_TITLES,
} from './index.ts';

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const pair = await crypto.subtle.generateKey(
  { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  true,
  ['sign', 'verify'],
);
const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
const pem = `-----BEGIN PRIVATE KEY-----
${btoa(String.fromCharCode(...der))}
-----END PRIVATE KEY-----
`;
const keyFile = JSON.stringify({
  type: 'service_account',
  client_email: 'counter@demo-project.iam.gserviceaccount.com',
  private_key: pem,
});

const bytes = (part: string) =>
  Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
const decode = (part: string) =>
  JSON.parse(new TextDecoder().decode(bytes(part))) as Record<string, unknown>;
/** A stand-in for fetch that answers from `answer`. */
const fakeFetch = (answer: (url: string, body: string | null) => Response) =>
  ((url: string, init?: RequestInit) =>
    Promise.resolve(answer(url, (init?.body as string | undefined) ?? null))) as typeof fetch;

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab';

const data: SheetExport = SheetExport.parse({
  orgName: 'Demo Coffee Co.',
  from: '2026-11-01',
  to: '2026-12-08',
  days: [
    {
      day: '2026-12-08',
      outlet: 'MP Nagar',
      bills: 42,
      salesPaise: 1250000,
      cashPaise: 500000,
      upiPaise: 700000,
      cardPaise: 50000,
      duePaise: 0,
      advancePaise: 0,
      duesReceivedPaise: 14900,
      discountPaise: 2500,
      taxPaise: 59524,
      voids: 1,
      voidPaise: 14900,
      expensesPaise: 30000,
    },
  ],
  items: [
    {
      day: '2026-12-08',
      outlet: 'MP Nagar',
      item: 'Cold Coffee',
      size: 'L',
      qty: 12,
      netPaise: 214800,
    },
    {
      day: '2026-12-08',
      outlet: 'MP Nagar',
      item: '=HYPERLINK("x")',
      size: null,
      qty: 1,
      netPaise: 100,
    },
  ],
  closes: [
    {
      day: '2026-12-08',
      outlet: 'MP Nagar',
      counter: 'T1',
      openedBy: 'Ravi',
      closedBy: 'Ravi',
      closedAt: '2026-12-08T17:30:00Z',
      openingPaise: 200000,
      expectedPaise: 700000,
      countedPaise: 695000,
      upiCountedPaise: 700000,
      cardCountedPaise: null,
    },
    {
      day: '2026-12-08',
      outlet: 'MP Nagar',
      counter: 'T2',
      openedBy: 'Asha',
      closedBy: null,
      closedAt: null,
      openingPaise: 100000,
      expectedPaise: null,
      countedPaise: null,
      upiCountedPaise: null,
      cardCountedPaise: null,
    },
  ],
  stock: [
    {
      outlet: 'MP Nagar',
      material: 'Milk',
      unit: 'ml',
      qty: 12500,
      lowAt: 5000,
      valuePaise: 75000,
      isLow: false,
    },
    {
      outlet: 'MP Nagar',
      material: 'Cups',
      unit: 'pc',
      qty: 20,
      lowAt: 50,
      valuePaise: -10,
      isLow: true,
    },
  ],
  expenses: [
    {
      day: '2026-12-08',
      outlet: null,
      category: 'Rent',
      amountPaise: 30000,
      paidVia: 'upi',
      vendor: null,
      note: '-advance',
    },
  ],
});

describe('service account', () => {
  it('reads the key file as JSON or base64', () => {
    expect(parseServiceAccount(keyFile).client_email).toContain('iam.gserviceaccount.com');
    const b64 = btoa(keyFile);
    expect(parseServiceAccount(b64).token_uri).toBe('https://oauth2.googleapis.com/token');
    expect(() => parseServiceAccount('{"client_email":"x"}')).toThrow();
  });

  it('signs a JWT Google can verify', async () => {
    const sa = parseServiceAccount(keyFile);
    const jwt = await serviceAccountJwt(sa, new Date('2026-12-08T10:00:00Z'));
    const [h = '', c = '', s = ''] = jwt.split('.');
    expect(decode(h)).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = decode(c);
    expect(claims.iss).toBe(sa.client_email);
    expect(claims.scope).toBe('https://www.googleapis.com/auth/spreadsheets');
    expect(Number(claims.exp) - Number(claims.iat)).toBe(3600);
    const input = new TextEncoder().encode(`${h}.${c}`);
    const ok = await crypto.subtle.verify(RSA, pair.publicKey, bytes(s), input);
    expect(base64url(bytes(s))).toBe(s);
    expect(ok).toBe(true);
  });

  it('swaps the JWT for an access token', async () => {
    const sa = parseServiceAccount(keyFile);
    let body = '';
    const fake = fakeFetch((_url, sent) => {
      body = sent ?? '';
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3599 }));
    });
    expect(await accessToken(sa, fake)).toBe('tok');
    expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    const failing = fakeFetch(() => new Response('no', { status: 400 }));
    await expect(accessToken(sa, failing)).rejects.toThrow('Google sign-in failed (400)');
  });
});

describe('layout', () => {
  it('finds the id in a sheet link', () => {
    expect(spreadsheetIdFrom(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)).toBe(ID);
    expect(spreadsheetIdFrom(` ${ID} `)).toBe(ID);
    expect(spreadsheetIdFrom('https://example.com/nothing')).toBeNull();
    expect(tabRange("Owner's notes")).toBe("'Owner''s notes'");
  });

  it('keeps names that look like formulas as text', () => {
    expect(asText('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(asText('+91 98')).toBe("'+91 98");
    expect(asText('Masala Chai')).toBe('Masala Chai');
    expect(asText(null)).toBe('');
  });

  it('writes rupees, big units and the short or over', () => {
    const tabs = sheetTabs(data, new Date('2026-12-08T12:00:00Z'));
    expect(tabs.map((t) => t.title)).toEqual([...TAB_TITLES]);
    const by = (title: string) => tabs.find((t) => t.title === title)?.values ?? [];
    expect(by('About')[1]?.[0]).toContain('8 Dec 2026');
    expect(by('Daily')[1]?.slice(0, 6)).toEqual(['2026-12-08', 'MP Nagar', 42, 12500, 5000, 7000]);
    expect(by('Items')[2]?.[2]).toBe('\'=HYPERLINK("x")');
    expect(by('Items')[2]?.[3]).toBe('');
    const closes = by('Day close');
    expect(closes[1]?.slice(4, 10)).toEqual([2000, 7000, 6950, -50, 7000, '']);
    expect(closes[1]?.[11]).toBe('11:00 pm');
    expect(closes[2]?.[7]).toBe('');
    expect(closes[2]?.[10]).toBe('Still open');
    expect(by('Stock')[1]).toEqual(['MP Nagar', 'Milk', 'L', 12.5, 5, 750, '']);
    expect(by('Stock')[2]).toEqual(['MP Nagar', 'Cups', 'pcs', 20, 50, 0, 'Yes']);
    expect(by('Expenses')[1]).toEqual([
      '2026-12-08',
      'All outlets',
      'Rent',
      300,
      'UPI',
      '',
      "'-advance",
    ]);
  });
});

describe('sync', () => {
  it('adds missing tabs once, then clears and writes', async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const fake = fakeFetch((url, sent) => {
      const body = sent ? (JSON.parse(sent) as unknown) : null;
      calls.push({ url, method: sent ? 'POST' : 'GET', body });
      if (url.includes('?fields=')) {
        return new Response(
          JSON.stringify({ sheets: [{ properties: { sheetId: 0, title: 'Daily' } }] }),
        );
      }
      if (
        url.endsWith(':batchUpdate') &&
        (body as { requests?: { addSheet?: unknown }[] }).requests?.[0]?.addSheet
      ) {
        const n = (body as { requests: unknown[] }).requests.length;
        return new Response(
          JSON.stringify({
            replies: Array.from({ length: n }, (_, i) => ({
              addSheet: { properties: { sheetId: i + 1 } },
            })),
          }),
        );
      }
      return new Response('{}');
    });
    await syncSheet(
      sheetsClient('tok', 'sa@x.iam.gserviceaccount.com', fake),
      ID,
      data,
      new Date(),
    );
    expect(calls.map((c) => `${c.method} ${c.url.split(ID)[1] ?? ''}`)).toEqual([
      'GET ?fields=sheets.properties(sheetId,title)',
      'POST :batchUpdate',
      'POST :batchUpdate',
      'POST /values:batchClear',
      'POST /values:batchUpdate',
    ]);
    const added = (
      calls[1]?.body as { requests: { addSheet: { properties: { title: string } } }[] }
    ).requests;
    expect(added.map((r) => r.addSheet.properties.title)).toEqual([
      'About',
      'Items',
      'Day close',
      'Stock',
      'Expenses',
    ]);
    const update = calls[4]?.body as { valueInputOption: string; data: { range: string }[] };
    expect(update.valueInputOption).toBe('USER_ENTERED');
    expect(update.data[3]?.range).toBe("'Day close'!A1");
  });

  it('explains a sheet that is not shared', async () => {
    const fake = fakeFetch(() => new Response('{}', { status: 403 }));
    await expect(
      syncSheet(sheetsClient('tok', 'sa@x.iam.gserviceaccount.com', fake), ID, data, new Date()),
    ).rejects.toThrow('Share the sheet with sa@x.iam.gserviceaccount.com as an Editor.');
  });
});
