import { addTables, listTables, removeTable, type ManagedOutlet } from '@repo/db';
import { sameTable, tableNames } from '@repo/pos-core';
import { Button, Icon, Input, Select, Sheet, SheetContent, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

/** The tables at each outlet, for the table map on the billing screen. */
export function TablesSheet({
  open,
  outlets,
  onClose,
}: {
  open: boolean;
  outlets: ManagedOutlet[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState('');
  const outlet = outlets.find((o) => o.id === picked) ?? outlets[0];
  const tables = useQuery({
    queryKey: ['outlet-tables', outlet?.id],
    enabled: open && outlet !== undefined,
    queryFn: () => listTables(db, outlet?.id ?? ''),
  });
  const [typed, setTyped] = useState('');
  const [area, setArea] = useState('');
  const [seats, setSeats] = useState('');
  const [busy, setBusy] = useState(false);

  const existing = tables.data ?? [];
  const names = tableNames(typed).filter((n) => !existing.some((t) => sameTable(t.name, n)));
  const areas = [...new Set(existing.map((t) => t.area))];

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      void queryClient.invalidateQueries({ queryKey: ['outlet-tables'] });
      void queryClient.invalidateQueries({ queryKey: ['menu'] });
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
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Tables"
        description="They show on the billing screen, free or with what’s on them."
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
          <form
            className="flex flex-col gap-3 border-b border-line pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!outlet || !tables.data || names.length === 0) return;
              void run(async () => {
                await addTables(
                  db,
                  {
                    orgId: outlet.orgId,
                    outletId: outlet.id,
                    names,
                    area,
                    seats: Number(seats) || null,
                  },
                  existing.length,
                );
                setTyped('');
              });
            }}
          >
            <Input
              label="Tables to add"
              placeholder="1-10, G1-G4"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
              }}
            />
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <Input
                label="Area (optional)"
                placeholder="Garden"
                maxLength={30}
                value={area}
                onChange={(e) => {
                  setArea(e.target.value);
                }}
              />
              <Input
                label="Seats"
                placeholder="4"
                inputMode="numeric"
                value={seats}
                onChange={(e) => {
                  setSeats(e.target.value.replace(/\D/g, '').slice(0, 2));
                }}
              />
            </div>
            <Button type="submit" variant="primary" busy={busy} disabled={names.length === 0}>
              {names.length === 0
                ? 'Add tables'
                : `Add ${String(names.length)} ${names.length === 1 ? 'table' : 'tables'}`}
            </Button>
          </form>
          {tables.data && existing.length === 0 ? (
            <p className="text-ink-2">
              No tables at {outlet?.name ?? 'this outlet'} yet. Type 1-10 to add ten at once.
            </p>
          ) : null}
          {areas.map((a) => (
            <section key={a} aria-label={a || 'Tables'}>
              {a || areas.length > 1 ? (
                <h3 className="text-sm font-semibold text-ink-2">{a || 'Main'}</h3>
              ) : null}
              <ul>
                {existing
                  .filter((t) => t.area === a)
                  .map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center gap-3 border-b border-line last:border-0"
                    >
                      <span className="num min-w-0 flex-1 truncate font-medium">
                        Table {t.name}
                      </span>
                      {t.seats ? (
                        <span className="num text-sm text-ink-2">
                          {t.seats} {t.seats === 1 ? 'seat' : 'seats'}
                        </span>
                      ) : null}
                      <Button
                        variant="ghost"
                        aria-label={`Remove table ${t.name}`}
                        className="w-tap px-0 text-danger"
                        disabled={busy}
                        onClick={() => {
                          void run(() => removeTable(db, t.id));
                        }}
                      >
                        <Icon icon={Trash2} size={18} />
                      </Button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
