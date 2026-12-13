import { brand } from '@repo/config/brand';
import type { ReactNode } from 'react';

/** The console's frame: a dark bar with the product and, once signed in, the business. */
export function Shell({
  business,
  end,
  children,
  narrow = false,
}: {
  business?: string;
  end?: ReactNode;
  children: ReactNode;
  narrow?: boolean;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="flex h-16 shrink-0 items-center gap-3 bg-ink px-4 text-canvas">
        <span className="font-display text-lg font-semibold">{brand.loyalty.name}</span>
        {business ? <span className="truncate text-canvas/70">{business}</span> : null}
        <span className="ml-auto">{end}</span>
      </header>
      <main
        className={`mx-auto flex w-full flex-1 flex-col gap-6 px-4 py-6 ${narrow ? 'max-w-md justify-center' : 'max-w-4xl'}`}
      >
        {children}
      </main>
    </div>
  );
}
