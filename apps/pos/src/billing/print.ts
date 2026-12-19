import { createElement, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type PaperWidth = 58 | 80;
/** Thermal receipts, or a full page for reports. */
export type Paper = PaperWidth | 'a4';

const PAPER_KEY = 'counter.paper-width';

export function savedPaperWidth(): PaperWidth {
  try {
    return localStorage.getItem(PAPER_KEY) === '58' ? 58 : 80;
  } catch {
    return 80;
  }
}

export function savePaperWidth(width: PaperWidth): void {
  localStorage.setItem(PAPER_KEY, String(width));
}

const PRINT_ON_PAID_KEY = 'counter.print-on-paid';

/** This device prints every bill as soon as it is paid (a switch on the Bill paid screen). */
export function printOnPaid(): boolean {
  try {
    return localStorage.getItem(PRINT_ON_PAID_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePrintOnPaid(on: boolean): void {
  try {
    localStorage.setItem(PRINT_ON_PAID_KEY, on ? '1' : '0');
  } catch {
    // Private mode: the switch lasts until the page reloads.
  }
}

interface CounterShell {
  print?: () => Promise<{ ok: boolean; reason: string }>;
}

/** Counter for Windows prints straight to the default printer (apps/desktop/preload.cjs). */
function shellPrint(): Promise<{ ok: boolean; reason: string }> | null {
  const shell = (window as { counterShell?: CounterShell }).counterShell;
  return shell?.print ? shell.print() : null;
}

/**
 * Prints one receipt and nothing else: it renders into #print-root (the only thing visible when
 * printing, see styles.css), calls the browser's print, then cleans up.
 */
export function usePrint() {
  const [job, setJob] = useState<{ node: ReactNode; width: Paper }>();

  useEffect(() => {
    if (!job) return;
    const done = () => {
      setJob(undefined);
    };
    window.addEventListener('afterprint', done, { once: true });
    const id = window.setTimeout(() => {
      const direct = shellPrint();
      if (!direct) {
        window.print();
        return;
      }
      // The Windows app prints to the default printer with no dialog; if it can't (no printer
      // set up), the usual dialog opens so the slip is never lost.
      void direct.then(
        (result) => {
          if (result.ok) done();
          else window.print();
        },
        () => {
          window.print();
        },
      );
    }, 50);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('afterprint', done);
    };
  }, [job]);

  const portal = job
    ? createPortal(
        createElement('div', { id: 'print-root', 'data-paper': job.width }, job.node),
        document.body,
      )
    : null;

  return {
    print: (node: ReactNode, width: Paper) => {
      setJob({ node, width });
    },
    portal,
    /** A slip is on its way to the printer. */
    busy: job !== undefined,
  };
}
