// The customer's screen: a second window on the counter PC, turned to the customer. The billing
// window tells it what to show over a BroadcastChannel, so it works offline and needs no sign-in.

export interface CustomerLine {
  name: string;
  detail: string;
  qty: number;
  amountPaise: number;
}

export type CustomerView =
  | { kind: 'idle' }
  | { kind: 'bill'; lines: CustomerLine[]; discountPaise: number; totalPaise: number }
  | { kind: 'upi'; amountPaise: number; payeeName: string; image: string }
  | {
      kind: 'paid';
      totalPaise: number;
      changePaise: number;
      feedbackUrl?: string;
      /** The bill has their number: show the loyalty stamp QR, when this counter has one. */
      stamp?: boolean;
    };

export interface Shop {
  name: string;
  outlet: string;
}

export interface CustomerState {
  shop: Shop;
  view: CustomerView;
}

type Message = { type: 'show'; state: CustomerState } | { type: 'hello' };

const NAME = 'counter-customer-screen';
const supported = typeof BroadcastChannel !== 'undefined';

let channel: BroadcastChannel | undefined;
let shop: Shop | undefined;
let base: CustomerView = { kind: 'idle' };
/** A UPI QR on the cashier's screen covers the bill until it goes away. */
let overlay: CustomerView | undefined;

function send(): void {
  if (!supported || !shop) return;
  if (!channel) {
    channel = new BroadcastChannel(NAME);
    // A customer screen opened (or reloaded) after us asks what to show.
    channel.onmessage = (event: MessageEvent<Message>) => {
      if (event.data.type === 'hello') send();
    };
  }
  channel.postMessage({ type: 'show', state: { shop, view: overlay ?? base } } satisfies Message);
}

/** The billing window: what the customer should see now. */
export function showCustomer(at: Shop, view: CustomerView): void {
  shop = at;
  base = view;
  send();
}

/** Puts something over the bill (a UPI QR). Returns how to take it away again. */
export function coverCustomer(view: CustomerView): () => void {
  overlay = view;
  send();
  return () => {
    if (overlay !== view) return;
    overlay = undefined;
    send();
  };
}

/** The customer's window: listens, and asks for the current view. Returns how to stop. */
export function watchCustomer(onState: (state: CustomerState) => void): () => void {
  if (!supported) return () => undefined;
  const listen = new BroadcastChannel(NAME);
  listen.onmessage = (event: MessageEvent<Message>) => {
    if (event.data.type === 'show') onState(event.data.state);
  };
  listen.postMessage({ type: 'hello' } satisfies Message);
  return () => {
    listen.close();
  };
}

interface ScreenDetails {
  currentScreen: object;
  screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number }[];
}

/**
 * Opens the customer's window, then moves it to the second screen when the browser can tell us
 * where that is. It opens first: waiting for the permission would get it blocked as a pop-up.
 */
export function openCustomerScreen(): boolean {
  const opened = window.open('/customer', NAME, 'popup,width=1024,height=700');
  if (!opened) return false;
  void moveToSecondScreen(opened);
  return true;
}

async function moveToSecondScreen(opened: Window): Promise<void> {
  const w = window as Window & { getScreenDetails?: () => Promise<ScreenDetails> };
  // The Windows app puts it there itself.
  if (!w.getScreenDetails || navigator.userAgent.includes('Electron')) return;
  try {
    const details = await w.getScreenDetails();
    const other = details.screens.find((s) => s !== details.currentScreen);
    if (!other) return;
    opened.moveTo(other.availLeft, other.availTop);
    opened.resizeTo(other.availWidth, other.availHeight);
  } catch {
    // Not allowed to see the screens: it stays here, and is dragged across.
  }
}
