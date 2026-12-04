// The tutorial video's script: recordings (one browser window each), their chapters, and the
// steps with what the narrator says. The recorder (record.spec.ts) performs each step while its
// line plays; tools/promo turns the recordings, voice and captions into the video. Pure data.

export type Device = 'desktop' | 'tablet' | 'phone';

export interface Step {
  id: string;
  say: string;
}

export interface Chapter {
  title: string;
  steps: Step[];
}

export interface Recording {
  id: string;
  device: Device;
  chapters: Chapter[];
}

export const RECORDINGS: Recording[] = [
  {
    id: 'hq',
    device: 'desktop',
    chapters: [
      {
        title: 'Sign up a café in Counter HQ',
        steps: [
          {
            id: 'hq-list',
            say: 'This is Counter HQ, your own console. It lists every café you have sold Counter to.',
          },
          {
            id: 'hq-new',
            say: 'To add a café, click New café, and type the business name as it should print on bills.',
          },
          { id: 'hq-owner', say: 'Then the owner’s name, email and mobile number.' },
          {
            id: 'hq-outlet',
            say: 'Add each outlet with a short code. The code goes on every bill number.',
          },
          {
            id: 'hq-period',
            say: 'Choose the first period: a free trial, or the price you agreed.',
          },
          {
            id: 'hq-create',
            say: 'Click Create café. It gets its own customer ID, and a set-up link you send to the owner on WhatsApp.',
          },
        ],
      },
    ],
  },
  {
    id: 'welcome',
    device: 'phone',
    chapters: [
      {
        title: 'The owner’s first sign-in',
        steps: [
          {
            id: 'wl-open',
            say: 'The owner opens the link on their phone, and chooses a password.',
          },
          { id: 'wl-home', say: 'That’s it. They land on My outlets, ready to set up.' },
          {
            id: 'wl-install',
            say: 'Tip: in Chrome, tap Add to Home screen, and Counter opens like an app.',
          },
        ],
      },
    ],
  },
  {
    id: 'setup',
    device: 'desktop',
    chapters: [
      {
        title: 'Set up the business',
        steps: [
          {
            id: 'su-signin',
            say: 'From here we use a café that is already set up. Owners sign in with email and password.',
          },
          {
            id: 'su-business',
            say: 'Business details hold the name and GSTIN printed on every bill.',
          },
          {
            id: 'su-outlet',
            say: 'Each outlet has its address and UPI ID, so the UPI QR shows the right amount.',
          },
        ],
      },
      {
        title: 'Menu',
        steps: [
          { id: 'su-menu', say: 'In Menu, add an item with its code, category, price and GST.' },
          {
            id: 'su-soldout',
            say: 'You can mark an item sold out at one outlet, or give that outlet its own price.',
          },
        ],
      },
      {
        title: 'Staff and counter tablets',
        steps: [
          { id: 'su-staff', say: 'In Staff and devices, add each cashier with a four-digit PIN.' },
          {
            id: 'su-tablet',
            say: 'Then add a counter tablet. You get an eight-letter code, valid for ten minutes.',
          },
        ],
      },
    ],
  },
  {
    id: 'counter',
    device: 'tablet',
    chapters: [
      {
        title: 'Pair the counter tablet',
        steps: [
          { id: 'pr-open', say: 'On the tablet, open Counter, and choose to use a pairing code.' },
          {
            id: 'pr-code',
            say: 'Type the code, and the tablet is ready. Your password never goes on it.',
          },
        ],
      },
      {
        title: 'A day at the counter',
        steps: [
          { id: 'ct-pin', say: 'Each cashier taps their name and types their PIN.' },
          {
            id: 'ct-start',
            say: 'Before the first bill, count the cash in the drawer, and start the day.',
          },
          { id: 'ct-items', say: 'Tap items to add them to the bill. Tap again for one more.' },
          { id: 'ct-note', say: 'Tap an item on the bill to add a note, like less sugar.' },
          { id: 'ct-table', say: 'For dine-in, add the table number.' },
          {
            id: 'ct-phone',
            say: 'Type the customer’s number. Next time, Counter greets them by name.',
          },
          {
            id: 'ct-discount',
            say: 'Discount takes a percent or rupees off, with a reason. More than ten percent needs a manager’s PIN.',
          },
          {
            id: 'ct-cash',
            say: 'Take the payment. For cash, Counter shows the change to give back.',
          },
          {
            id: 'ct-receipt',
            say: 'Print the bill on fifty-eight or eighty millimetre paper, or send it on WhatsApp.',
          },
          {
            id: 'ct-upi',
            say: 'For UPI, a QR with the amount filled in shows on the screen for the customer to scan.',
          },
        ],
      },
      {
        title: 'Cash drawer and day close',
        steps: [
          { id: 'dr-drawer', say: 'The Drawer shows what should be in the cash drawer right now.' },
          { id: 'dr-out', say: 'Note any cash taken out or put in, with a reason.' },
          {
            id: 'dr-close',
            say: 'At closing, count the cash. Counter shows if anything is short or over.',
          },
          {
            id: 'dr-done',
            say: 'The day goes into the log book, and you can print a slip to keep with the cash.',
          },
          {
            id: 'dr-lock',
            say: 'Press Lock when you leave, and the next person signs in with their PIN. Billing keeps working even without internet.',
          },
        ],
      },
    ],
  },
  {
    id: 'owner',
    device: 'phone',
    chapters: [
      {
        title: 'On the owner’s phone',
        steps: [
          {
            id: 'ow-home',
            say: 'On the owner’s phone, My outlets shows today’s sales at a glance.',
          },
          {
            id: 'ow-dash',
            say: 'All outlets opens the live dashboard: sales by hour, top items and payment mix, updating as bills come in.',
          },
        ],
      },
    ],
  },
  {
    id: 'office',
    device: 'desktop',
    chapters: [
      {
        title: 'Bills and the log book',
        steps: [
          {
            id: 'of-bills',
            say: 'Bills shows every tablet’s bills by day. Reprint, share, or void with a reason.',
          },
          {
            id: 'of-logbook',
            say: 'The Log book has a page for every day: who opened and closed, and the cash, short or over.',
          },
        ],
      },
      {
        title: 'Reports',
        steps: [
          {
            id: 'of-reports',
            say: 'Reports cover sales by day, item, staff and hour, with GST and discounts.',
          },
          { id: 'of-export', say: 'Any table downloads as a spreadsheet, or prints as a PDF.' },
        ],
      },
      {
        title: 'Inventory',
        steps: [
          { id: 'in-material', say: 'In Inventory, add the materials you buy, like coffee beans.' },
          {
            id: 'in-recipe',
            say: 'Give an item its recipe. Every sale then takes that stock out by itself.',
          },
          { id: 'in-purchase', say: 'Record what you buy, and the stock and cost update.' },
        ],
      },
      {
        title: 'Expenses, profit and customers',
        steps: [
          { id: 'ex-add', say: 'Expenses and profit: add rent, salaries and other spending.' },
          {
            id: 'ex-pnl',
            say: 'Profit and loss then shows your real profit, after GST and costs.',
          },
          {
            id: 'cu-list',
            say: 'Customers shows your regulars, new faces and lapsed ones, with visits and spend.',
          },
          {
            id: 'end',
            say: 'That’s Counter. Install it on any tablet, phone or computer, and it updates itself.',
          },
        ],
      },
    ],
  },
];
