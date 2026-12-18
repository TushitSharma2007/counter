import { describe, expect, it } from 'vitest';
import type { AccountsExport } from './accounts.ts';
import {
  accessToken,
  asText,
  authUrl,
  base64url,
  cashTab,
  CASH_NOTE,
  planCash,
  cupRefill,
  cupsTab,
  dayTableTab,
  targetTab,
  timingsTab,
  exchangeCode,
  googleClient,
  monthsCovered,
  OutletExport,
  outletTabs,
  pkce,
  RECONNECT,
  type SheetJob,
  syncOutlet,
  tabRange,
} from './index.ts';

/** A stand-in for fetch that answers from `answer`. */
const fakeFetch = (answer: (url: string, body: string | null, method: string) => Response) =>
  ((url: string, init?: RequestInit) =>
    Promise.resolve(
      answer(url, (init?.body as string | undefined) ?? null, init?.method ?? 'GET'),
    )) as typeof fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const close = {
  day: '2026-12-02',
  counter: 'T1',
  openedBy: 'Ravi',
  closedBy: 'Ravi',
  closedAt: '2026-12-02T17:30:00Z',
  openingPaise: 367000,
  openingCount: { '500': 6, '100': 6, '50': 1, '20': 1 },
  closingCount: { '500': 7, '100': 5, '50': 1, '20': 2 },
  expectedPaise: 400000,
  countedPaise: 409000,
  expectedUpiPaise: 352200,
  countedUpiPaise: 352400,
  expectedCardPaise: 0,
  countedCardPaise: null,
};

const data: OutletExport = OutletExport.parse({
  orgName: 'Coffee Century',
  outletName: 'MP Nagar',
  outletCode: 'MPN',
  from: '2026-11-01',
  to: '2026-12-08',
  days: [
    {
      day: '2026-12-08',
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
  items: [{ day: '2026-12-08', item: '=HYPERLINK("x")', size: null, qty: 1, netPaise: 100 }],
  categories: [{ day: '2026-12-08', category: 'Cold Coffee', bills: 9, qty: 12, netPaise: 214800 }],
  closes: [
    close,
    {
      ...close,
      counter: 'T2',
      closedAt: null,
      closedBy: null,
      countedPaise: null,
      closingCount: null,
      countedUpiPaise: null,
    },
  ],
  stock: [
    { material: 'Milk', unit: 'ml', qty: 12500, lowAt: 5000, valuePaise: 75000, isLow: false },
    { material: 'Cups', unit: 'pc', qty: 20, lowAt: 50, valuePaise: -10, isLow: true },
  ],
  expenses: [
    {
      day: '2026-12-08',
      category: 'Rent',
      amountPaise: 30000,
      paidVia: 'upi',
      vendor: null,
      note: '-advance',
    },
  ],
});

describe('Google sign-in', () => {
  it('makes a PKCE pair and a consent link for drive.file only', async () => {
    const { verifier, challenge } = await pkce();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    expect(challenge).toBe(base64url(new Uint8Array(digest)));
    const url = new URL(
      authUrl({
        clientId: 'cid',
        redirectUri: 'http://127.0.0.1:5285/api/google/callback',
        state: 's1',
        challenge,
      }),
    );
    expect(url.searchParams.get('scope')).toBe(
      'openid email https://www.googleapis.com/auth/drive.file',
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('reads the email and refresh token from the code exchange', async () => {
    const idToken = ['x', base64url(JSON.stringify({ email: 'seller@gmail.com' })), 'sig'].join(
      '.',
    );
    let sent = '';
    const fake = fakeFetch((_url, body) => {
      sent = body ?? '';
      return json({ access_token: 'a', refresh_token: 'r-123', id_token: idToken });
    });
    const got = await exchangeCode(
      { clientId: 'c', clientSecret: 's', code: 'code', verifier: 'v', redirectUri: 'http://x' },
      fake,
    );
    expect(got).toEqual({ email: 'seller@gmail.com', refreshToken: 'r-123' });
    expect(sent).toContain('code_verifier=v');
  });

  it('asks to reconnect when Google refuses the refresh token', async () => {
    const account = { clientId: 'c', clientSecret: 's', refreshToken: 'r' };
    expect(
      await accessToken(
        account,
        fakeFetch(() => json({ access_token: 'tok' })),
      ),
    ).toBe('tok');
    await expect(
      accessToken(
        account,
        fakeFetch(() => json({ error: 'invalid_grant' }, 400)),
      ),
    ).rejects.toThrow(RECONNECT);
  });
});

describe('layout', () => {
  it('keeps names that look like formulas as text', () => {
    expect(asText('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(asText('Masala Chai')).toBe('Masala Chai');
    expect(asText(null)).toBe('');
    expect(tabRange("Owner's notes")).toBe("'Owner''s notes'");
  });

  it('covers last month and this one', () => {
    expect(monthsCovered('2026-11-01', '2026-12-08')).toEqual(['2026-12', '2026-11']);
    expect(monthsCovered('2026-12-01', '2027-01-03')).toEqual(['2027-01', '2026-12']);
  });

  it('lays the cash out like the café’s Excel, a block per close, with formulas', () => {
    const tab = cashTab('2026-12', data.closes);
    expect(tab.title).toBe('Cash Dec 2026');
    const v = tab.values;
    // Two closes the same day: each says which counter, kept as text.
    expect(v[0]?.[0]).toBe("'02-12-2026 · T1");
    expect(v[0]?.[8]).toBe("'02-12-2026 · T2");
    expect(v[2]?.slice(0, 7)).toEqual(['CASH', 'COUNT', 'VALUE', '', 'CASH', 'COUNT', 'VALUE']);
    // Each value is the note times the count; the second block's columns start at I.
    expect(v[3]?.slice(0, 7)).toEqual([500, 6, '=A4*B4', '', 500, 7, '=E4*F4']);
    expect(v[3]?.slice(8, 11)).toEqual([500, 6, '=I4*J4']);
    expect(v[12]?.[2]).toBe('=SUM(C4:C12)');
    expect(v[12]?.[6]).toBe('=SUM(G4:G12)');
    // PET (POS) against ATC (actual): cash taken = the closing total less the opening total.
    expect(v[15]?.slice(0, 4)).toEqual(['CASH', 330, '=G13-C13', '=C16-B16']);
    expect(v[16]?.slice(0, 4)).toEqual(['UPI', 3522, 3524, '=C17-B17']);
    expect(v[17]?.slice(0, 4)).toEqual(['CARD', 0, '', '']);
    expect(v[19]?.slice(0, 4)).toEqual([
      'FINAL',
      '=SUM(B16:B18)',
      '=SUM(C16:C18)',
      '=SUM(D16:D18)',
    ]);
    expect(tab.formats).toContainEqual({ row: 19, col: 3, highlight: true, red: true });
    expect(tab.formats).toContainEqual({ row: 15, col: 3, red: true });
    // The open drawer: no closing count, no actuals.
    expect(v[1]?.[12]).toBe('CLOSING (still open)');
    expect(v[19]?.slice(8, 10)).toEqual(['FINAL', '=SUM(J16:J18)']);
    expect(v[19]?.[10]).toBe('');
    expect(v[21]).toEqual([CASH_NOTE]);
    expect(cashTab('2026-11', data.closes).values).toEqual([['No day closes this month yet.']]);
  });

  it('keeps older cash blocks as the café left them and rewrites the last two days', () => {
    const tab = cashTab('2026-12', data.closes);
    const head = [
      tab.values[0]?.map((x) => (typeof x === 'string' ? x.replace(/^'/, '') : x)) ?? [],
      tab.values[1] ?? [],
    ];
    // Both closes are on 2 Dec; from 8 Dec on is live, so the closed T1 block stays as it is
    // and the still-open T2 block is written again.
    const plan = planCash('2026-12', data.closes, head, CASH_NOTE, '2026-12-07');
    expect(plan?.writes.map((w) => w.col)).toEqual([8]);
    // A tab without the note is still in the old layout: written whole.
    expect(planCash('2026-12', data.closes, head, undefined, '2026-12-07')).toBeNull();
    // A close the sheet doesn't have yet goes on the right.
    const later = { ...data.closes[0]!, day: '2026-12-09', counter: 'T1' };
    const more = planCash('2026-12', [...data.closes, later], head, CASH_NOTE, '2026-12-08');
    expect(more?.writes.map((w) => [w.col, w.values[0]?.[0]])).toEqual([
      [8, "'02-12-2026 · T2"],
      [16, "'09-12-2026"],
    ]);
  });

  it('orders the tabs and writes rupees and big units', () => {
    const tabs = outletTabs(data, new Date('2026-12-08T12:00:00Z'));
    expect(tabs.map((t) => t.title)).toEqual([
      'About',
      'Cash Dec 2026',
      'Cash Nov 2026',
      'Daily sales',
      'Items',
      'Categories',
      'Stock',
      'Cups',
      'Timings',
      'Target',
      'Expenses',
    ]);
    const by = (title: string) => tabs.find((t) => t.title === title)?.values ?? [];
    expect(by('About')[0]?.[0]).toBe('Coffee Century · MP Nagar');
    // Day-by-day tabs: a Total row of formulas, the header, then the days.
    expect(by('Daily sales')[0]?.slice(0, 3)).toEqual(['Total', '=SUM(B2:B)', '=SUM(C2:C)']);
    expect(by('Daily sales')[1]?.[0]).toBe('Business day');
    expect(by('Daily sales')[2]?.slice(0, 4)).toEqual(['2026-12-08', 42, 12500, 5000]);
    expect(by('Items')[2]?.slice(1, 3)).toEqual(['\'=HYPERLINK("x")', '']);
    expect(by('Categories')[2]).toEqual(['2026-12-08', 'Cold Coffee', 9, 12, 2148]);
    expect(by('Stock')[1]).toEqual(['Milk', 'L', 12.5, 5, 750, '']);
    expect(by('Stock')[2]).toEqual(['Cups', 'pcs', 20, 50, 0, 'Yes']);
    expect(by('Stock')[4]).toEqual(['Total', '', '', '', '=SUM(E2:E3)']);
    expect(by('Expenses')[0]?.slice(0, 3)).toEqual(['Total', '', '=SUM(C2:C)']);
    expect(by('Expenses')[2]).toEqual(['2026-12-08', 'Rent', 300, 'UPI', '', "'-advance"]);
    expect(by('Cups')).toHaveLength(2);
    expect(tabs.find((t) => t.title === 'Cups')?.frozen).toBe(2);
  });

  it('measures each day against its own target or a seventh of the week, short in red', () => {
    const table = targetTab([
      {
        day: '2026-12-05',
        weekStart: '2026-11-29',
        weekTargetPaise: null,
        dayTargetPaise: null,
        dayTargetSet: false,
        salesPaise: 900000,
        weekSalesPaise: 900000,
      },
      {
        day: '2026-12-06',
        weekStart: '2026-12-06',
        weekTargetPaise: 7000000,
        dayTargetPaise: 1000000,
        dayTargetSet: false,
        salesPaise: 1200000,
        weekSalesPaise: 1200000,
      },
      {
        day: '2026-12-07',
        weekStart: '2026-12-06',
        weekTargetPaise: 7000000,
        dayTargetPaise: 1500000,
        dayTargetSet: true,
        salesPaise: 850000,
        weekSalesPaise: 2050000,
      },
    ]);
    const tab = dayTableTab(table);
    expect(tab.title).toBe('Target');
    // Total, header, and two days (a day with no target at all is left out); newest first.
    expect(tab.values).toHaveLength(4);
    expect(tab.values[0]?.slice(3, 7)).toEqual(['=SUM(D2:D)', '', '=SUM(F2:F)', '=SUM(G2:G)']);
    expect(tab.values[2]).toEqual([
      '2026-12-07',
      '2026-12-06',
      70000,
      15000,
      'Set for the day',
      8500,
      '=IF(D3="","",F3-D3)',
      '=IF(N(D3)>0,FLOOR(F3/D3*100),"")',
      20500,
      20000,
      '=IF(J3="","",I3-J3)',
      '=IF(N(C3)>0,FLOOR(I3/C3*100),"")',
    ]);
    // Sunday: a seventh of the week's target, and the week should be at a seventh too.
    expect(tab.values[3]?.slice(3, 6)).toEqual([10000, 'Week ÷ 7', 12000]);
    expect(tab.values[3]?.[9]).toBe(10000);
    expect(tab.formats).toContainEqual({ row: 2, col: 6, red: true });
    expect(tab.formats).toContainEqual({ row: 2, col: 7, red: true });
    expect(tab.formats).not.toContainEqual({ row: 3, col: 6, red: true });
  });

  it('shows when each day opened and closed, late opening and early closing in red', () => {
    const tab = dayTableTab(
      timingsTab([
        {
          day: '2026-12-01',
          shouldOpenAt: '2026-12-01T03:30:00+00:00',
          openedAt: '2026-12-01T03:42:40+00:00',
          openedBy: 'Ravi',
          lateMinutes: 12,
          shouldCloseAt: '2026-12-01T17:30:00+00:00',
          closedAt: '2026-12-01T17:20:00+00:00',
          closedBy: 'Asha',
          closeMinutes: -10,
        },
        {
          day: '2026-12-02',
          shouldOpenAt: null,
          openedAt: '2026-12-02T03:20:00+00:00',
          openedBy: 'Ravi',
          lateMinutes: null,
          shouldCloseAt: null,
          closedAt: null,
          closedBy: null,
          closeMinutes: null,
        },
      ]),
    );
    expect(tab.title).toBe('Timings');
    expect(tab.values[3]).toEqual([
      '2026-12-01',
      '9:00 am',
      '9:12 am',
      'Ravi',
      12,
      '11:00 pm',
      '10:50 pm',
      'Asha',
      -10,
    ]);
    expect(tab.values[2]).toEqual([
      '2026-12-02',
      '',
      '8:50 am',
      'Ravi',
      '',
      '',
      'Still open',
      '',
      '',
    ]);
    expect(tab.formats).toContainEqual({ row: 3, col: 4, red: true });
    expect(tab.formats).toContainEqual({ row: 3, col: 8, red: true });
  });

  it('lays out cup closing like the café’s sheet, a cup short in red', () => {
    const tab = dayTableTab(
      cupsTab([
        {
          day: '2026-12-14',
          cup: 'Cup 350 ml',
          lastNight: 50,
          fromStore: 20,
          openingExpected: 70,
          openingCounted: 69,
          sold: 2,
          wasted: 2,
          closingExpected: 65,
          closingCounted: 60,
        },
        {
          day: '2026-12-14',
          cup: 'Cup 240 ml',
          lastNight: 10,
          fromStore: 0,
          openingExpected: null,
          openingCounted: null,
          sold: 3,
          wasted: 0,
          closingExpected: 7,
          closingCounted: 8,
        },
      ]),
    );
    expect(tab.title).toBe('Cups');
    expect(tab.values[2]).toEqual([
      '2026-12-14',
      'Cup 350 ml',
      50,
      20,
      70,
      69,
      '=IF(OR(F3="",E3=""),"",F3-E3)',
      2,
      2,
      65,
      60,
      '=IF(OR(K3="",J3=""),"",K3-J3)',
      20,
      40,
      '=IF(N3<=24,MIN(50-N3,M3),0)',
      '=N3+O3',
      '=M3-O3',
    ]);
    expect(tab.values[3]).toEqual([
      '2026-12-14',
      'Cup 240 ml',
      10,
      0,
      '',
      '',
      '=IF(OR(F4="",E4=""),"",F4-E4)',
      3,
      0,
      7,
      8,
      '=IF(OR(K4="",J4=""),"",K4-J4)',
      0,
      8,
      '=IF(N4<=24,MIN(50-N4,M4),0)',
      '=N4+O4',
      '=M4-O4',
    ]);
    expect(tab.formats).toContainEqual({ row: 2, col: 6, red: true });
    expect(tab.formats).toContainEqual({ row: 2, col: 11, red: true });
    expect(tab.formats).not.toContainEqual({ row: 3, col: 11, red: true });
  });

  it('opens sealed cups (SRC) when the counter (TOC) is down to 24, to bring it to 50', () => {
    const day = (d: string, fromStore: number, used: number, lastNight: number) => ({
      day: d,
      cup: 'Cup 350 ml',
      lastNight,
      fromStore,
      sold: used,
      wasted: 0,
      closingExpected: null,
      closingCounted: null,
    });
    const refill = cupRefill([
      // 30 open; 100 sealed come from the store; 10 sold: 20 open left, so 30 are opened.
      day('2026-12-14', 100, 10, 30),
      // 50 open, 70 sealed; 20 sold: 30 open, nothing to open.
      day('2026-12-15', 0, 20, 120),
      // 30 open; 28 sold: 2 open, so 48 opened of the 70.
      day('2026-12-16', 0, 28, 100),
      // 50 open, 22 sealed; 40 sold: 10 open, only 22 sealed to open.
      day('2026-12-17', 0, 40, 72),
    ]);
    expect(refill.get('2026-12-14|Cup 350 ml')).toEqual({ src: 100, toc: 20, open: 30 });
    expect(refill.get('2026-12-15|Cup 350 ml')).toEqual({ src: 70, toc: 30, open: 0 });
    expect(refill.get('2026-12-16|Cup 350 ml')).toEqual({ src: 70, toc: 2, open: 48 });
    expect(refill.get('2026-12-17|Cup 350 ml')).toEqual({ src: 22, toc: 10, open: 22 });
  });

  it('carries the sealed cups in from days before the sheet', () => {
    const tab = cupsTab(
      [
        {
          day: '2026-12-15',
          cup: 'Cup 350 ml',
          lastNight: 120,
          fromStore: 0,
          openingExpected: null,
          openingCounted: null,
          sold: 20,
          wasted: 0,
          closingExpected: 100,
          closingCounted: null,
        },
      ],
      [
        {
          day: '2026-12-14',
          cup: 'Cup 350 ml',
          lastNight: 30,
          fromStore: 100,
          sold: 10,
          wasted: 0,
          closingExpected: 120,
          closingCounted: null,
        },
      ],
    );
    const whole = dayTableTab(tab);
    expect(whole.values).toHaveLength(3);
    expect(whole.values[2]?.slice(12, 14)).toEqual([70, 30]);
  });
});

const job: SheetJob = {
  org_id: 'org-1',
  org_name: 'Coffee Century',
  customer_code: 'C-1001',
  outlet_id: 'outlet-1',
  outlet_name: 'MP Nagar',
  outlet_code: 'MPN',
  spreadsheet_id: null,
  accounts_spreadsheet_id: null,
  folder_id: null,
  shared_with: [],
  owner_emails: ['owner@example.com'],
};
const SHEET = 'sheet1234567890abcdefghijk';

describe('sync', () => {
  it('makes the folder and sheet, shares with the owner, and writes every tab', async () => {
    const calls: string[] = [];
    let added: { title: string }[] = [];
    let removed: number[] = [];
    const fake = fakeFetch((url, body, method) => {
      const path = url.replace(/^https:\/\/[^/]+/, '');
      calls.push(`${method} ${path.split('?')[0] ?? ''}`);
      const sent = body ? (JSON.parse(body) as Record<string, unknown>) : {};
      if (path.startsWith('/drive/v3/files?')) {
        return json({
          id: sent.mimeType === 'application/vnd.google-apps.folder' ? 'folder1234567' : SHEET,
        });
      }
      if (path.includes('?fields=sheets')) {
        return json({ sheets: [{ properties: { sheetId: 0, title: 'Sheet1' } }] });
      }
      const requests = (sent.requests ?? []) as Record<
        string,
        { properties?: { title: string }; sheetId?: number }
      >[];
      if (requests[0]?.addSheet) {
        added = requests.flatMap((r) => (r.addSheet?.properties ? [r.addSheet.properties] : []));
        removed = requests.flatMap((r) =>
          r.deleteSheet?.sheetId !== undefined ? [r.deleteSheet.sheetId] : [],
        );
        return json({
          replies: requests.map((_, i) => ({ addSheet: { properties: { sheetId: i + 1 } } })),
        });
      }
      return json({});
    });
    const result = await syncOutlet(
      googleClient('tok', fake),
      job,
      data,
      'root1234567890',
      new Date(),
    );
    expect(result).toEqual({
      folderId: 'folder1234567',
      sharedWith: ['owner@example.com'],
      spreadsheetId: SHEET,
      accountsSpreadsheetId: null,
      error: null,
      busy: false,
    });
    expect(calls).toEqual([
      'POST /drive/v3/files',
      'POST /drive/v3/files/folder1234567/permissions',
      'POST /drive/v3/files',
      `GET /v4/spreadsheets/${SHEET}`,
      `POST /v4/spreadsheets/${SHEET}:batchUpdate`,
      `POST /v4/spreadsheets/${SHEET}:batchUpdate`,
      `POST /v4/spreadsheets/${SHEET}/values:batchClear`,
      `POST /v4/spreadsheets/${SHEET}/values:batchUpdate`,
    ]);
    expect(added.map((t) => t.title)).toHaveLength(12);
    expect(removed).toEqual([0]);
  });

  it('makes the accounts workbook next to the outlet’s sheet', async () => {
    const names: string[] = [];
    const fake = fakeFetch((url, body) => {
      const path = url.replace(/^https:\/\/[^/]+/, '');
      const sent = body ? (JSON.parse(body) as Record<string, unknown>) : {};
      if (path.startsWith('/drive/v3/files?')) {
        names.push(String(sent.name));
        return json({ id: 'accounts1234567890abcdefgh' });
      }
      if (path.includes('?fields=sheets')) {
        return json({ sheets: [{ properties: { sheetId: 0, title: 'Sheet1' } }] });
      }
      const requests = (sent.requests ?? []) as Record<string, unknown>[];
      if (requests[0]?.addSheet) {
        return json({
          replies: requests.map((_, i) => ({ addSheet: { properties: { sheetId: i + 1 } } })),
        });
      }
      return json({});
    });
    const accounts: AccountsExport = {
      orgName: 'Coffee Century',
      outletName: 'MP Nagar',
      gstScheme: 'regular',
      shownFrom: '2026-12-01',
      today: '2026-12-14',
      months: [],
      days: [],
      purchases: [],
      expenses: [],
      fixedAssets: [],
      entries: [],
    };
    const result = await syncOutlet(
      googleClient('tok', fake),
      {
        ...job,
        spreadsheet_id: SHEET,
        folder_id: 'folder1234567',
        shared_with: ['owner@example.com'],
      },
      data,
      'root1234567890',
      new Date(),
      accounts,
    );
    expect(names).toEqual(['Coffee Century · MP Nagar · Accounts']);
    expect(result.accountsSpreadsheetId).toBe('accounts1234567890abcdefgh');
    expect(result.error).toBeNull();
  });

  it('changes only the live days of a sheet that already has formulas', async () => {
    const titles = outletTabs(data, new Date()).map((t) => t.title);
    let structure: unknown[] = [];
    let writes: { range: string }[] = [];
    let cleared: string[] = [];
    const fake = fakeFetch((url, body, method) => {
      const path = decodeURIComponent(url.replace(/^https:\/\/[^/]+/, ''));
      if (path.includes('?fields=sheets')) {
        return json({
          sheets: titles.map((title, i) => ({
            properties: { sheetId: i, title, gridProperties: { rowCount: 1000, columnCount: 26 } },
          })),
        });
      }
      if (path.includes('values:batchGet')) {
        const ranges = [...new URL(url).searchParams.getAll('ranges')];
        return json({
          valueRanges: ranges.map((r) =>
            r.startsWith("'Daily sales'")
              ? // The sheet has 6 Dec (kept, with the café's own edits) and nothing newer.
                { values: [['Total'], ['Business day'], [46362]] }
              : { values: [] },
          ),
        });
      }
      if (path.includes('values:batchClear')) {
        cleared = (JSON.parse(body ?? '{}') as { ranges: string[] }).ranges;
        return json({});
      }
      if (path.includes('values:batchUpdate')) {
        writes = (JSON.parse(body ?? '{}') as { data: { range: string }[] }).data;
        return json({});
      }
      if (method === 'POST' && path.includes(':batchUpdate')) {
        const requests = (JSON.parse(body ?? '{}') as { requests: unknown[] }).requests;
        if (requests.some((r) => typeof r === 'object' && r !== null && 'insertDimension' in r))
          structure = requests;
        return json({ replies: [] });
      }
      return json({});
    });
    const result = await syncOutlet(
      googleClient('tok', fake),
      {
        ...job,
        spreadsheet_id: SHEET,
        folder_id: 'folder1234567',
        shared_with: ['owner@example.com'],
      },
      data,
      'root1234567890',
      new Date('2026-12-08T12:00:00Z'),
    );
    expect(result.error).toBeNull();
    // Daily sales is not cleared: 8 Dec goes in as a new row on top, 6 Dec is left alone.
    expect(cleared).not.toContain("'Daily sales'");
    expect(cleared).toContain("'Items'");
    expect(structure).toContainEqual({
      insertDimension: {
        range: {
          sheetId: titles.indexOf('Daily sales'),
          dimension: 'ROWS',
          startIndex: 2,
          endIndex: 3,
        },
        inheritFromBefore: false,
      },
    });
    expect(
      structure.some((r) => typeof r === 'object' && r !== null && 'deleteDimension' in r),
    ).toBe(false);
    expect(writes.map((w) => w.range)).toContain("'Daily sales'!A3");
  });

  it('takes the folder away from an owner who was removed, never from the seller', async () => {
    const calls: string[] = [];
    const fake = fakeFetch((url, _body, method) => {
      const path = url.replace(/^https:\/\/[^/]+/, '');
      calls.push(`${method} ${path.split('?')[0] ?? ''}`);
      if (path.includes('/permissions?fields=')) {
        return json({
          permissions: [
            { id: 'p-seller', role: 'owner', emailAddress: 'seller@example.com' },
            { id: 'p-old', role: 'writer', emailAddress: 'Old-Owner@example.com' },
            { id: 'p-now', role: 'writer', emailAddress: 'owner@example.com' },
          ],
        });
      }
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (path.includes('?fields=sheets')) return json({ sheets: [] });
      return json({ replies: [] });
    });
    const result = await syncOutlet(
      googleClient('tok', fake),
      {
        ...job,
        spreadsheet_id: SHEET,
        folder_id: 'folder1234567',
        shared_with: ['owner@example.com', 'old-owner@example.com'],
      },
      data,
      'root1234567890',
      new Date(),
    );
    expect(result.error).toBeNull();
    expect(result.sharedWith).toEqual(['owner@example.com']);
    expect(calls).toContain('DELETE /drive/v3/files/folder1234567/permissions/p-old');
    expect(calls.filter((c) => c.startsWith('DELETE'))).toHaveLength(1);
  });

  it('keeps access when the café shows no owner at all', async () => {
    const calls: string[] = [];
    const fake = fakeFetch((url, _body, method) => {
      calls.push(`${method} ${url}`);
      if (url.includes('?fields=sheets')) return json({ sheets: [] });
      return json({ replies: [] });
    });
    const result = await syncOutlet(
      googleClient('tok', fake),
      {
        ...job,
        spreadsheet_id: SHEET,
        folder_id: 'folder1234567',
        shared_with: ['owner@example.com'],
        owner_emails: [],
      },
      data,
      'root1234567890',
      new Date(),
    );
    expect(result.sharedWith).toEqual(['owner@example.com']);
    expect(calls.some((c) => c.includes('/permissions'))).toBe(false);
  });

  it('forgets a sheet that was deleted, so the next run makes a new one', async () => {
    const fake = fakeFetch(() => json({}, 404));
    const result = await syncOutlet(
      googleClient('tok', fake),
      {
        ...job,
        folder_id: 'folder1234567',
        shared_with: ['owner@example.com'],
        spreadsheet_id: SHEET,
      },
      data,
      'root1234567890',
      new Date(),
    );
    expect(result.spreadsheetId).toBeNull();
    expect(result.folderId).toBe('folder1234567');
    expect(result.error).toBe('The sheet was deleted. Counter makes a new one next hour.');
  });

  it('stops the run when Google is busy', async () => {
    const fake = fakeFetch(() => new Response('rateLimitExceeded', { status: 403 }));
    const result = await syncOutlet(
      googleClient('tok', fake),
      job,
      data,
      'root1234567890',
      new Date(),
    );
    expect(result.busy).toBe(true);
    expect(result.error).toBe('Google is busy. It will try again next hour.');
  });
});
