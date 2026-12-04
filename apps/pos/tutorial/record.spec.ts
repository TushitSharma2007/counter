// Records the tutorial: each recording is one browser window doing the steps in steps.ts, each
// step held for as long as its narration lasts. Writes the videos and a timeline for tools/promo.
//   pnpm db:reset && pnpm exec playwright test -c playwright.tutorial.config.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { RECORDINGS, type Device } from './steps.ts';

const POS = 'http://localhost:5290';
const HQ = 'http://127.0.0.1:5286';
const PROMO = new URL('../../../tools/promo/', import.meta.url);
const OUT = new URL('public/tutorial/', PROMO);

const voice = new Map(
  (
    JSON.parse(readFileSync(new URL('src/tutorial/voice.generated.json', PROMO), 'utf8')) as {
      segments: { id: string; duration: number }[];
    }
  ).segments.map((s) => [s.id, s.duration]),
);

const SIZES: Record<Device, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 1280, height: 800 },
  phone: { width: 412, height: 915 },
};

// Shows where the "finger" goes: a cursor dot that follows the mouse and a ring on every tap.
const POINTER = `
addEventListener('DOMContentLoaded', () => {
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;z-index:2147483647;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(31,26,23,.28);border:2px solid rgba(255,255,255,.9);pointer-events:none;left:-40px;top:-40px;transition:left .18s ease-out, top .18s ease-out';
  document.documentElement.appendChild(dot);
  addEventListener('pointermove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
  addEventListener('pointerdown', (e) => {
    dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px';
    const ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;z-index:2147483647;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;border:3px solid #c8793f;pointer-events:none;left:' + e.clientX + 'px;top:' + e.clientY + 'px';
    document.documentElement.appendChild(ring);
    ring.animate([{ transform: 'scale(.4)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 550, easing: 'ease-out' }).onfinish = () => ring.remove();
  }, true);
});`;

interface Timeline {
  id: string;
  device: Device;
  video: string;
  width: number;
  height: number;
  duration: number;
  chapters: { title: string; at: number }[];
  steps: { id: string; at: number; duration: number }[];
}

class Recorder {
  readonly timeline: Timeline;
  private t0 = Date.now();
  private chapterIndex = 0;
  private stepIndex = 0;

  constructor(
    readonly page: Page,
    readonly context: BrowserContext,
    id: string,
  ) {
    const rec = RECORDINGS.find((r) => r.id === id);
    if (!rec) throw new Error(`No recording ${id}`);
    const size = SIZES[rec.device];
    this.timeline = {
      id,
      device: rec.device,
      video: `tutorial/${id}.webm`,
      ...size,
      duration: 0,
      chapters: [],
      steps: [],
    };
  }

  private now() {
    return (Date.now() - this.t0) / 1000;
  }

  /** Performs the next step of the script while its line plays, then holds until it ends. */
  async step(id: string, action: () => Promise<void> = () => Promise.resolve()) {
    const rec = RECORDINGS.find((r) => r.id === this.timeline.id);
    const chapter = rec?.chapters[this.chapterIndex];
    const expected = chapter?.steps[this.stepIndex];
    if (expected?.id !== id)
      throw new Error(`Step ${id} out of order (expected ${expected?.id ?? 'none'})`);
    if (this.stepIndex === 0)
      this.timeline.chapters.push({ title: chapter?.title ?? '', at: this.now() });
    const at = this.now();
    const duration = voice.get(id) ?? 4;
    await action();
    const left = at + duration + 0.7 - this.now();
    if (left > 0) await this.page.waitForTimeout(left * 1000);
    this.timeline.steps.push({ id, at, duration });
    this.stepIndex += 1;
    if (this.stepIndex >= (chapter?.steps.length ?? 0)) {
      this.chapterIndex += 1;
      this.stepIndex = 0;
    }
  }

  async finish(): Promise<Timeline> {
    await this.page.waitForTimeout(800);
    this.timeline.duration = this.now();
    const video = this.page.video();
    await this.context.close();
    await video?.saveAs(fileURLToPath(new URL(`${this.timeline.id}.webm`, OUT)));
    return this.timeline;
  }
}

async function open(browser: Browser, id: string, device: Device, baseURL = POS) {
  const size = SIZES[device];
  const context = await browser.newContext({
    baseURL,
    viewport: size,
    recordVideo: { dir: 'test-results/tutorial/raw', size },
    hasTouch: device !== 'desktop',
    acceptDownloads: true,
  });
  await context.addInitScript(POINTER);
  const page = await context.newPage();
  return new Recorder(page, context, id);
}

const type = (selector: ReturnType<Page['getByLabel']>, text: string) =>
  selector.pressSequentially(text, { delay: 55 });

async function ownerSignIn(page: Page) {
  await page.goto('/login');
  await type(page.getByLabel('Email'), 'owner@demo-coffee.test');
  await type(page.getByLabel('Password'), 'demo-owner-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/home$/);
}

test('record the tutorial', async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const timelines: Timeline[] = [];
  // Saved after every recording, so a failure later keeps what was recorded.
  const save = () => {
    writeFileSync(
      new URL('src/tutorial/timeline.generated.json', PROMO),
      `${JSON.stringify({ recordings: timelines }, null, 2)}
`,
    );
  };
  const stamp = String(Date.now()).slice(-4);
  const cafe = 'Chai Point';

  // 1. Counter HQ: sign up a café. --------------------------------------------------------------
  {
    const r = await open(browser, 'hq', 'desktop', HQ);
    const { page } = r;
    await page.goto('/');
    await r.step('hq-list', async () => {
      await expect(page.getByRole('table', { name: 'Cafés' })).toBeVisible();
    });
    await r.step('hq-new', async () => {
      await page.getByRole('link', { name: 'New café' }).click();
      await type(page.getByLabel('Business name'), cafe);
    });
    await r.step('hq-owner', async () => {
      await type(page.getByLabel('Owner’s name'), 'Meera Iyer');
      await type(page.getByLabel('Email'), `meera.${stamp}@example.com`);
      await type(page.getByLabel('Mobile (for WhatsApp)'), '9876543210');
    });
    await r.step('hq-outlet', async () => {
      await type(page.getByLabel('Outlet 1 name'), 'MP Nagar');
      await type(page.getByLabel('Bill code').first(), 'MPN');
      await type(page.getByLabel('City').first(), 'Bhopal');
    });
    await r.step('hq-period', async () => {
      await page.getByRole('button', { name: '14-day trial' }).click();
    });
    let link = '';
    await r.step('hq-create', async () => {
      await page.getByRole('button', { name: 'Create café' }).click();
      await expect(page.getByRole('heading', { name: `${cafe} is set up` })).toBeVisible();
      link = await page.getByRole('textbox', { name: 'Set-up link' }).inputValue();
    });
    timelines.push(await r.finish());
    save();

    // 2. The owner's first sign-in, on their phone. ------------------------------------------------
    const w = await open(browser, 'welcome', 'phone');
    await w.page.goto(link);
    await expect(w.page.getByRole('heading', { name: 'Welcome to Counter' })).toBeVisible();
    await w.step('wl-open', async () => {
      await w.page.getByRole('button', { name: 'Continue' }).click();
      await expect(w.page.getByLabel('New password')).toBeVisible();
      await type(w.page.getByLabel('New password'), 'chai-point-2026');
      await type(w.page.getByLabel('Type it again'), 'chai-point-2026');
    });
    await w.step('wl-home', async () => {
      await w.page.getByRole('button', { name: 'Save password and continue' }).click();
      await expect(w.page).toHaveURL(/\/home$/);
    });
    await w.step('wl-install');
    timelines.push(await w.finish());
    save();
  }

  // 3. Setting up the business (the demo café). ---------------------------------------------------
  let pairingCode = '';
  {
    const r = await open(browser, 'setup', 'desktop');
    const { page } = r;
    await r.step('su-signin', () => ownerSignIn(page));
    await r.step('su-business', async () => {
      await page.getByRole('button', { name: /^Business details/ }).click();
      await page.waitForTimeout(2500);
      await page.keyboard.press('Escape');
    });
    await r.step('su-outlet', async () => {
      await page.getByRole('button', { name: 'Details of Arera Colony' }).click();
      await page.waitForTimeout(2500);
      await page.keyboard.press('Escape');
    });
    await r.step('su-menu', async () => {
      await page.getByRole('link', { name: /^Menu/ }).click();
      await page.getByRole('button', { name: 'Add item' }).click();
      const editor = page.getByRole('dialog', { name: 'Add an item' });
      await type(editor.getByLabel('Name'), 'Rose Milk');
      await type(editor.getByLabel('Code'), 'RSM');
      await editor.getByLabel('Category').selectOption({ label: 'Shakes' });
      await type(editor.getByLabel('Price', { exact: true }), '99');
      await editor.getByRole('button', { name: 'Add to menu' }).click();
      await expect(page.getByText('Item added', { exact: true })).toBeVisible();
    });
    await r.step('su-soldout', async () => {
      await page.getByLabel('Prices and availability at').selectOption({ label: 'At MP Nagar' });
      await page.getByRole('switch', { name: 'Rose Milk available at MP Nagar' }).click();
    });
    await r.step('su-staff', async () => {
      await page.getByRole('link', { name: 'My outlets' }).click();
      await page.getByRole('link', { name: /Staff & devices/ }).click();
      await page.getByRole('button', { name: 'Add staff' }).click();
      const editor = page.getByRole('dialog', { name: 'Add staff' });
      await type(editor.getByLabel('Name'), 'Anita Rao');
      await editor.getByRole('checkbox', { name: /Arera Colony/ }).check();
      await type(editor.getByLabel('PIN'), '4826');
      await editor.getByRole('button', { name: 'Add staff' }).click();
      await expect(page.getByText('Staff added', { exact: true })).toBeVisible();
    });
    await r.step('su-tablet', async () => {
      await page.getByRole('tab', { name: 'Counter tablets' }).click();
      await page.getByRole('button', { name: 'Add a counter tablet' }).first().click();
      await type(page.getByLabel('Tablet name'), 'Front counter');
      await page.getByRole('button', { name: 'Get a code' }).click();
      const code = page.getByLabel(/^Pairing code /);
      await expect(code).toBeVisible();
      pairingCode = ((await code.textContent()) ?? '').replace(/[^A-Z0-9]/gi, '');
    });
    timelines.push(await r.finish());
    save();
  }

  // 4. The counter tablet: pairing, a day of billing, the drawer. ----------------------------------
  {
    const r = await open(browser, 'counter', 'tablet');
    const { page } = r;
    await page.goto('/login');
    await r.step('pr-open', async () => {
      await page
        .getByRole('link', { name: 'Setting up a counter tablet? Use a pairing code' })
        .click();
    });
    await r.step('pr-code', async () => {
      await type(page.getByLabel('Pairing code'), pairingCode);
      await page.getByRole('button', { name: 'Set up tablet' }).click();
      await expect(page).toHaveURL(/\/pin$/);
    });
    await r.step('ct-pin', async () => {
      await page.getByRole('button', { name: /Anita Rao/ }).click();
      await expect(page.getByRole('group', { name: 'PIN for Anita Rao' })).toBeVisible();
      await page.keyboard.type('4826', { delay: 220 });
      await expect(page.getByRole('heading', { name: 'Start the day' })).toBeVisible();
    });
    await r.step('ct-start', async () => {
      await page.keyboard.type('2000', { delay: 180 });
      await page.getByRole('button', { name: /^Start the day with/ }).click();
      await expect(page.getByRole('region', { name: 'All items' })).toBeVisible();
    });
    const bill = page.getByRole('complementary', { name: 'Bill' });
    await r.step('ct-items', async () => {
      await page.getByRole('button', { name: /^Masala Chai,/ }).click();
      await page.waitForTimeout(500);
      await page.getByRole('button', { name: /^Masala Chai,/ }).click();
      await page.waitForTimeout(500);
      await page.getByRole('button', { name: /^Veg Puff,/ }).click();
    });
    await r.step('ct-note', async () => {
      await bill.getByRole('button', { name: 'Options for Masala Chai' }).click();
      const options = page.getByRole('dialog', { name: 'Masala Chai × 2' });
      await options.getByRole('button', { name: 'Less sugar' }).click();
      await page.waitForTimeout(600);
      await options.getByRole('button', { name: 'Done' }).click();
    });
    await r.step('ct-table', async () => {
      await bill.getByRole('radio', { name: 'Dine-in' }).click();
      await type(bill.getByPlaceholder('e.g. 4'), '4');
    });
    await r.step('ct-phone', async () => {
      await type(bill.getByLabel('Loyalty or customer phone number'), '9876543210');
    });
    await r.step('ct-discount', async () => {
      await bill.getByRole('button', { name: 'Discount' }).click();
      const discount = page.getByRole('dialog', { name: 'Discount on the bill' });
      await discount.getByRole('button', { name: '20%' }).click();
      await discount.getByRole('button', { name: 'Staff' }).click();
      await page.waitForTimeout(700);
      await discount.getByRole('button', { name: /^Take/ }).click();
      await bill.getByRole('button', { name: /^Pay / }).click();
      const approve = page.getByRole('dialog', {
        name: 'A manager needs to approve this discount',
      });
      await approve.getByRole('button', { name: /Rohan Mehta/ }).click();
      await page.keyboard.type('2580', { delay: 220 });
      await expect(page.getByRole('dialog', { name: 'Take payment' })).toBeVisible();
    });
    await r.step('ct-cash', async () => {
      const pay = page.getByRole('dialog', { name: 'Take payment' });
      await pay.getByRole('button', { name: '₹200' }).click();
      await page.waitForTimeout(1500);
      await pay.getByRole('button', { name: 'Bill paid' }).click();
      await expect(page.getByRole('dialog', { name: 'Bill paid' })).toBeVisible();
    });
    await r.step('ct-receipt', async () => {
      await page.waitForTimeout(3500);
      await page
        .getByRole('dialog', { name: 'Bill paid' })
        .getByRole('button', { name: 'New bill' })
        .click();
    });
    await r.step('ct-upi', async () => {
      await page.getByRole('button', { name: /^Espresso,/ }).click();
      await bill.getByRole('button', { name: /^Pay / }).click();
      const pay = page.getByRole('dialog', { name: 'Take payment' });
      await pay.getByRole('radio', { name: 'UPI' }).click();
      await expect(pay.getByRole('img', { name: /UPI QR for/ })).toBeVisible();
      await page.waitForTimeout(2500);
      await pay.getByRole('button', { name: 'Payment received' }).click();
      await page
        .getByRole('dialog', { name: 'Bill paid' })
        .getByRole('button', { name: 'New bill' })
        .click();
    });
    const drawer = page.getByRole('dialog', { name: 'Cash drawer' });
    await r.step('dr-drawer', async () => {
      await page.getByRole('button', { name: 'Cash drawer' }).click();
      await expect(drawer).toBeVisible();
    });
    await r.step('dr-out', async () => {
      await drawer.getByRole('button', { name: 'Cash out' }).click();
      const out = page.getByRole('dialog', { name: 'Cash out' });
      const pad = out.getByRole('group', { name: 'Cash out amount' });
      for (const k of ['4', '5', '0'])
        await pad.getByRole('button', { name: k, exact: true }).click();
      await out.getByRole('button', { name: 'Milk & supplies' }).click();
      await out.getByRole('button', { name: /^Note cash out/ }).click();
      await expect(drawer).toBeVisible();
    });
    await r.step('dr-close', async () => {
      await drawer.getByRole('button', { name: 'Close the day' }).click();
      const closing = page.getByRole('dialog', { name: 'Close the day' });
      const pad = closing.getByRole('group', { name: 'Counted cash' });
      for (const k of ['1', '6', '5', '0'])
        await pad.getByRole('button', { name: k, exact: true }).click();
      await page.waitForTimeout(1500);
      await closing.getByRole('button', { name: 'Close the day' }).click();
      await expect(page.getByRole('heading', { name: 'Day closed' })).toBeVisible();
    });
    await r.step('dr-done', async () => {
      await page.getByRole('button', { name: /Print day close slip/ }).hover();
      await page.waitForTimeout(2500);
      await page.getByRole('button', { name: 'Done' }).click();
    });
    await r.step('dr-lock', async () => {
      await page.getByRole('button', { name: 'Lock' }).click();
      await expect(page).toHaveURL(/\/pin$/);
    });
    timelines.push(await r.finish());
    save();
  }

  // 5. The owner's phone. ----------------------------------------------------------------------
  {
    const r = await open(browser, 'owner', 'phone');
    const { page } = r;
    await page.goto('/login');
    await page.getByLabel('Email').fill('owner@demo-coffee.test');
    await page.getByLabel('Password').fill('demo-owner-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/home$/);
    await r.step('ow-home');
    await r.step('ow-dash', async () => {
      await page.getByRole('link', { name: /^All outlets/ }).click();
      await expect(page.getByRole('region', { name: 'Sales' })).toBeVisible();
      await page.waitForTimeout(3000);
      await page.mouse.wheel(0, 700);
    });
    timelines.push(await r.finish());
    save();
  }

  // 6. The back office on a PC. ------------------------------------------------------------------
  {
    const r = await open(browser, 'office', 'desktop');
    const { page } = r;
    await page.goto('/login');
    await page.getByLabel('Email').fill('owner@demo-coffee.test');
    await page.getByLabel('Password').fill('demo-owner-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/home$/);
    const back = () => page.getByRole('link', { name: 'My outlets' }).click();

    await r.step('of-bills', async () => {
      await page.getByRole('link', { name: /^Bills/ }).click();
      await page.getByRole('listitem').getByRole('button').first().click();
      await page.waitForTimeout(3000);
      await page.keyboard.press('Escape');
    });
    await r.step('of-logbook', async () => {
      await back();
      await page.getByRole('link', { name: /^Log book/ }).click();
    });
    await r.step('of-reports', async () => {
      await back();
      await page.getByRole('link', { name: /^Reports/ }).click();
      await page.getByRole('radio', { name: 'Today' }).click();
      await page.waitForTimeout(1500);
      await page.getByRole('tab', { name: 'Items' }).click();
    });
    await r.step('of-export', async () => {
      await page.getByRole('tab', { name: 'GST' }).click();
      await page.waitForTimeout(1500);
      await page
        .getByRole('region', { name: 'GST by rate' })
        .getByRole('button', { name: 'CSV' })
        .hover();
    });
    await r.step('in-material', async () => {
      await back();
      await page.getByRole('link', { name: /^Inventory/ }).click();
      await page.getByRole('tab', { name: 'Materials' }).click();
      await page.getByRole('button', { name: 'Add material' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add a material' });
      await type(dialog.getByLabel('Name'), 'Coffee beans');
      await dialog.getByRole('radio', { name: /Weight/ }).click();
      await type(dialog.getByLabel(/Warn when stock falls to/), '1');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(dialog).toBeHidden();
    });
    await r.step('in-recipe', async () => {
      await page.getByRole('tab', { name: 'Recipes' }).click();
      await page.getByRole('button', { name: 'Espresso', exact: true }).click();
      const recipe = page.getByRole('dialog', { name: 'Recipe: Espresso' });
      await recipe
        .getByLabel('Material 1', { exact: true })
        .selectOption({ label: 'Coffee beans' });
      await type(recipe.getByLabel('Qty (g)'), '18');
      await page.waitForTimeout(800);
      await recipe.getByRole('button', { name: 'Save recipe' }).click();
      await expect(recipe).toBeHidden();
    });
    await r.step('in-purchase', async () => {
      await page.getByRole('button', { name: 'Purchase' }).click();
      const purchase = page.getByRole('dialog', { name: 'Record a purchase' });
      await purchase
        .getByLabel('Material 1', { exact: true })
        .selectOption({ label: 'Coffee beans' });
      await type(purchase.getByLabel('Qty (kg)'), '2');
      await type(purchase.getByLabel('Amount'), '2400');
      await purchase.getByRole('button', { name: /^Add ₹/ }).click();
      await expect(purchase).toBeHidden();
      await page.getByRole('tab', { name: /^Stock/ }).click();
    });
    await r.step('ex-add', async () => {
      await back();
      await page.getByRole('link', { name: /^Expenses & profit/ }).click();
      await page.getByRole('button', { name: /^Add/ }).click();
      const add = page.getByRole('dialog', { name: 'Add an expense' });
      await type(add.getByLabel('Amount'), '45000');
      await add.getByRole('button', { name: 'Rent' }).click();
      await add.getByRole('radio', { name: 'Bank' }).click();
      await add.getByRole('button', { name: 'Add expense' }).click();
      await expect(add).toBeHidden();
    });
    await r.step('ex-pnl', async () => {
      await page.getByRole('radio', { name: 'This month' }).click();
    });
    await r.step('cu-list', async () => {
      await back();
      await page.getByRole('link', { name: /^Customers/ }).click();
    });
    await r.step('end', async () => {
      await back();
    });
    timelines.push(await r.finish());
    save();
  }

  writeFileSync(
    new URL('src/tutorial/timeline.generated.json', PROMO),
    `${JSON.stringify({ recordings: timelines }, null, 2)}\n`,
  );
});
