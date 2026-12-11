import {
  fetchMenu,
  fetchPlatformSettings,
  savePlatformSettings,
  type ManagedOutlet,
  type MenuItem,
  type PlatformSettings,
} from '@repo/db';
import { CHANNEL_LABEL, CHANNELS, markedUp, priceKey, type Channel } from '@repo/pos-core';
import {
  Button,
  formatINR,
  Input,
  parseRupees,
  rupeesText,
  Segmented,
  Select,
  Sheet,
  SheetContent,
  Switch,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';

/** The owner's set-up for each platform at each outlet: on or off, what they keep, their prices. */
export function PlatformSheet({
  open,
  outlets,
  onClose,
}: {
  open: boolean;
  outlets: ManagedOutlet[];
  onClose: () => void;
}) {
  const [picked, setPicked] = useState('');
  const [platform, setPlatform] = useState<Channel>('zomato');
  const outlet = outlets.find((o) => o.id === picked) ?? outlets[0];
  const settings = useQuery({
    queryKey: ['platform-settings', outlet?.id],
    enabled: open && outlet !== undefined,
    queryFn: () => fetchPlatformSettings(db, outlet?.id ?? ''),
  });
  const menu = useQuery({
    queryKey: ['menu', outlet?.id, 'platforms'],
    enabled: open && outlet !== undefined,
    queryFn: () => fetchMenu(db, { outletId: outlet?.id ?? '' }),
  });
  const current = settings.data?.find((s) => s.platform === platform);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Zomato and Swiggy"
        description="How they sell your menu, and what they keep."
      >
        <div className="flex flex-col gap-4">
          {outlets.length > 1 ? (
            <Select
              label="Outlet"
              value={outlet?.id ?? ''}
              options={outlets.map((o) => ({ value: o.id, label: o.name }))}
              onChange={(e) => {
                setPicked(e.target.value);
              }}
            />
          ) : null}
          <Segmented
            label="Platform"
            size="lg"
            value={platform}
            options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))}
            onChange={setPlatform}
          />
          {settings.isError || menu.isError ? (
            <p className="text-danger">Couldn’t load. Check your connection and try again.</p>
          ) : !outlet || !current || !menu.data ? (
            <p className="text-ink-2">Loading…</p>
          ) : (
            <PlatformForm
              key={`${outlet.id}:${platform}`}
              outlet={outlet}
              others={outlets.filter((o) => o.id !== outlet.id)}
              saved={current}
              items={menu.data.items}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** "20", "20.5", "-5" as basis points; undefined when it isn't a percentage. */
function percentBp(text: string): number | undefined {
  const t = text.trim();
  const minus = t.startsWith('-');
  const bp = parseRupees(minus ? t.slice(1) : t);
  return bp === undefined ? undefined : minus ? -bp : bp;
}

interface PriceRow {
  key: string;
  label: string;
  menuPaise: number;
}

function priceRows(items: MenuItem[]): PriceRow[] {
  return items.flatMap((i) =>
    i.variants.length > 0
      ? i.variants.map((v) => ({
          key: priceKey(i.id, v.id),
          label: `${i.name}, ${v.name}`,
          menuPaise: v.pricePaise,
        }))
      : [{ key: i.id, label: i.name, menuPaise: i.pricePaise }],
  );
}

function PlatformForm({
  outlet,
  others,
  saved,
  items,
}: {
  outlet: ManagedOutlet;
  others: ManagedOutlet[];
  saved: PlatformSettings;
  items: MenuItem[];
}) {
  const queryClient = useQueryClient();
  const name = CHANNEL_LABEL[saved.platform];
  const [isOn, setIsOn] = useState(saved.isOn);
  const [keep, setKeep] = useState(saved.keepBp === null ? '' : String(saved.keepBp / 100));
  const [markup, setMarkup] = useState(saved.markupBp === 0 ? '' : String(saved.markupBp / 100));
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(saved.prices).map(([k, v]) => [k, rupeesText(v)])),
  );
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);

  const keepBp = keep.trim() === '' ? null : percentBp(keep);
  const keepError =
    keepBp === undefined || (keepBp !== null && (keepBp < 0 || keepBp > 7_500))
      ? 'Between 0 and 75'
      : undefined;
  const markupBp = markup.trim() === '' ? 0 : percentBp(markup);
  const markupError =
    markupBp === undefined || markupBp < -5_000 || markupBp > 30_000
      ? 'Between -50 and 300'
      : undefined;
  const typed = Object.entries(prices).filter(([, v]) => v.trim() !== '');
  const badPrice = typed.some(([, v]) => parseRupees(v) === undefined);
  const ok = !keepError && !markupError && !badPrice;

  const rows = priceRows(items);
  const q = find.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.label.toLowerCase().includes(q)) : rows;

  const save = async (at: ManagedOutlet[]) => {
    if (!ok || keepBp === undefined || markupBp === undefined) return;
    setBusy(true);
    try {
      for (const o of at) {
        await savePlatformSettings(
          db,
          { orgId: o.orgId, outletId: o.id },
          {
            platform: saved.platform,
            isOn,
            keepBp,
            markupBp,
            prices: Object.fromEntries(typed.map(([k, v]) => [k, parseRupees(v) ?? 0])),
          },
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['platform-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['platform-report'] });
      void queryClient.invalidateQueries({ queryKey: ['menu'] });
      toast({
        title: `${name} saved`,
        description:
          at.length > 1
            ? `At all ${String(at.length)} outlets.`
            : 'Counters have it when they next load the menu.',
        tone: 'success',
      });
    } catch {
      toast({
        title: 'Couldn’t save',
        description: 'Check your connection and try again.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save([outlet]);
      }}
    >
      <Switch
        checked={isOn}
        onChange={setIsOn}
        label={`Take ${name} orders at ${outlet.name}`}
        text={isOn ? `${name} shows under Delivery` : `Not selling on ${name} here`}
      />
      <Input
        label="They keep"
        suffix="%"
        inputMode="decimal"
        placeholder="Not known yet"
        value={keep}
        hint="Everything they take: commission, the GST on it and payment fees. Not sure? Leave it empty and add a payout: it shows what they really kept."
        {...(keepError ? { error: keepError } : {})}
        onChange={(e) => {
          setKeep(e.target.value);
        }}
      />
      <Input
        label="Their prices above your menu"
        suffix="%"
        placeholder="0"
        value={markup}
        hint="Rounded to the rupee, add-ons too. Leave it empty if you list the same prices."
        {...(markupError ? { error: markupError } : {})}
        onChange={(e) => {
          setMarkup(e.target.value);
        }}
      />

      <fieldset className="flex flex-col gap-2 border-t border-line pt-4">
        <legend className="sr-only">Prices on {name}</legend>
        <p className="font-semibold">Prices on {name}</p>
        <p className="text-sm text-ink-2">
          Type a price only where it differs from the one shown. Use the price before their GST.
        </p>
        {rows.length > 8 ? (
          <Input
            label="Find an item"
            hideLabel
            placeholder="Find an item"
            value={find}
            onChange={(e) => {
              setFind(e.target.value);
            }}
          />
        ) : null}
        <ul>
          {shown.map((r) => {
            const value = prices[r.key] ?? '';
            return (
              <li
                key={r.key}
                className="grid grid-cols-[1fr_7.5rem] items-center gap-3 border-b border-line py-2 last:border-0"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.label}</p>
                  <p className="num text-sm text-ink-2">{formatINR(r.menuPaise)} on your menu</p>
                </div>
                <Input
                  label={`${r.label} on ${name}`}
                  hideLabel
                  prefix="₹"
                  inputMode="decimal"
                  placeholder={rupeesText(markedUp(r.menuPaise, markupError ? 0 : (markupBp ?? 0)))}
                  value={value}
                  {...(value.trim() !== '' && parseRupees(value) === undefined
                    ? { error: 'Not a price' }
                    : {})}
                  onChange={(e) => {
                    setPrices({ ...prices, [r.key]: e.target.value });
                  }}
                />
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap gap-2 border-t border-line bg-surface px-4 py-3">
        <Button type="submit" variant="primary" size="lg" busy={busy} disabled={!ok}>
          Save
        </Button>
        {others.length > 0 ? (
          <Button
            size="lg"
            disabled={!ok || busy}
            onClick={() => {
              void save([outlet, ...others]);
            }}
          >
            Save for all outlets
          </Button>
        ) : null}
      </div>
    </form>
  );
}
