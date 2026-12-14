import { acceptDispatch, type DeviceAuth, type Dispatch } from '@repo/db';
import { Button, DialogContent, Input, toast } from '@repo/ui';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { bigUnit, formatQty, fromBig, toBig } from '../lib/units.ts';

/**
 * Accept a dispatch from the central store: what came, line by line, filled in as sent. Less
 * than was sent is the store's loss; the stock goes into this outlet when accepted.
 */
export function AcceptDispatchBody({
  dispatch,
  from,
  byName,
  device,
  onDone,
}: {
  dispatch: Pick<Dispatch, 'id' | 'number' | 'lines'>;
  from: string;
  byName: string;
  device?: DeviceAuth;
  onDone: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(dispatch.lines.map((l) => [l.materialId, String(toBig(l.qty, l.unit))])),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const came = (materialId: string, unit: Dispatch['lines'][number]['unit']) =>
    fromBig(Number(qty[materialId] ?? ''), unit);

  const accept = async () => {
    const lines = dispatch.lines.map((l) => ({
      materialId: l.materialId,
      qty: came(l.materialId, l.unit),
    }));
    if (lines.some((l) => !Number.isFinite(l.qty) || l.qty < 0)) {
      setError('Check the quantities.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await acceptDispatch(db, { orderId: dispatch.id, lines, by: { name: byName } }, device);
      toast({ title: `Order ${String(dispatch.number)} accepted`, tone: 'success' });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save. Check the internet and try again.');
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title={`Accept order ${String(dispatch.number)} from ${from}`}
      description="Check what came. Change a quantity if less came, or 0 if it didn’t come. It goes into stock when you accept."
      footer={
        <>
          {error ? (
            <p role="alert" className="mr-auto text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button variant="accent" size="lg" busy={busy} onClick={() => void accept()}>
            Accept
          </Button>
        </>
      }
    >
      <ul>
        {dispatch.lines.map((l) => {
          const got = came(l.materialId, l.unit);
          const short = Number.isFinite(got) ? l.qty - got : 0;
          return (
            <li
              key={l.materialId}
              className="grid grid-cols-[1fr_8rem] items-center gap-3 border-b border-line py-2 last:border-0"
            >
              <div className="min-w-0">
                <p className="font-medium">{l.name}</p>
                <p className={`num text-sm ${short > 0 ? 'text-danger' : 'text-ink-2'}`}>
                  Sent {formatQty(l.qty, l.unit)}
                  {short > 0 ? ` · ${formatQty(short, l.unit)} short` : ''}
                  {short < 0 ? ` · ${formatQty(-short, l.unit)} more` : ''}
                </p>
              </div>
              <Input
                label={`${l.name} came (${bigUnit(l.unit)})`}
                hideLabel
                numeric
                inputMode="decimal"
                suffix={bigUnit(l.unit)}
                value={qty[l.materialId] ?? ''}
                onChange={(e) => {
                  setQty({ ...qty, [l.materialId]: e.target.value.replace(/[^\d.]/g, '') });
                }}
              />
            </li>
          );
        })}
      </ul>
    </DialogContent>
  );
}
