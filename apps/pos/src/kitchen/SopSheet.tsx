import type { Sop } from '@repo/db';
import { cx, Icon, Input, Sheet, SheetContent } from '@repo/ui';
import { ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';

const keyOf = (s: Sop) => s.itemId ?? s.materialId ?? s.name;

/**
 * How to make things, on the kitchen screen: one item's steps when opened from a ticket, or the
 * whole list (items first, then batches made here) from the top bar.
 */
export function SopSheet({
  sops,
  open,
  focus,
  onOpenChange,
}: {
  sops: Sop[];
  open: boolean;
  /** The item or batch to open at; null for the list. */
  focus: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {open ? <SopBody key={focus ?? 'all'} sops={sops} focus={focus} /> : null}
    </Sheet>
  );
}

function SopBody({ sops, focus }: { sops: Sop[]; focus: string | null }) {
  const [openKey, setOpenKey] = useState<string | null>(focus);
  const [query, setQuery] = useState('');
  const focused = focus ? sops.find((s) => keyOf(s) === focus) : undefined;
  const q = query.trim().toLowerCase();
  const shown = sops.filter((s) => !q || s.name.toLowerCase().includes(q));
  const items = shown.filter((s) => s.itemId);
  const batches = shown.filter((s) => s.materialId);

  if (focused) {
    return (
      <SheetContent side="right" theme="dark" title={`How to make: ${focused.name}`}>
        <Steps text={focused.steps} />
      </SheetContent>
    );
  }

  const group = (title: string, list: Sop[]) =>
    list.length === 0 ? null : (
      <section aria-label={title} className="flex flex-col">
        <h3 className="pt-3 pb-1 text-sm font-semibold text-ink-2">{title}</h3>
        <ul>
          {list.map((s) => {
            const key = keyOf(s);
            const isOpen = openKey === key;
            return (
              <li key={key} className="border-b border-line last:border-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    setOpenKey(isOpen ? null : key);
                  }}
                  className="flex min-h-tap w-full items-center justify-between gap-3 py-2 text-left text-md font-semibold active:bg-sunken"
                >
                  {s.name}
                  <Icon
                    icon={ChevronDown}
                    size={18}
                    className={cx('shrink-0 text-ink-2', isOpen && 'rotate-180')}
                  />
                </button>
                {isOpen ? (
                  <div className="pb-3">
                    <Steps text={s.steps} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <SheetContent side="right" theme="dark" title="How to make">
      <div className="flex flex-col">
        {sops.length > 6 ? (
          <Input
            label="Find"
            hideLabel
            placeholder="Find a drink or batch"
            prefix={<Icon icon={Search} size={18} />}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        ) : null}
        {group('Menu items', items)}
        {group('Made here', batches)}
        {shown.length === 0 ? <p className="py-6 text-ink-2">Nothing by that name.</p> : null}
      </div>
    </SheetContent>
  );
}

/** Steps as written: one line each, numbered lines kept as the owner typed them. */
function Steps({ text }: { text: string }) {
  return (
    <ol className="flex flex-col gap-2">
      {text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, i) => (
          <li key={i} className="text-md leading-snug">
            {line}
          </li>
        ))}
    </ol>
  );
}
