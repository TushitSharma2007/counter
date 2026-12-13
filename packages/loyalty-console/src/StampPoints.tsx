import { addStampPoint, setStampPointActive, unpairDisplay, type StampPoint } from '@repo/db';
import { Button, Icon, Input, Segmented, Select, StatusPill, toast } from '@repo/ui';
import { MonitorSmartphone, Nfc, Plus } from 'lucide-react';
import { useState } from 'react';
import { failure, useDb } from './context.tsx';
import type { ConsoleOutlet } from './LoyaltySettings.tsx';

type Kind = 'nfc_basic' | 'qr_rotating';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'nfc_basic', label: 'NFC stamp' },
  { value: 'qr_rotating', label: 'QR screen' },
];

/** The stamps at the counter: NFC tags, and screens showing the QR that changes every 30 s. */
export function StampPoints({
  points,
  outlets,
  onWrite,
  onPair,
  onChanged,
}: {
  points: StampPoint[];
  outlets: ConsoleOutlet[];
  onWrite: (p: StampPoint) => void;
  onPair: (p: StampPoint) => void;
  onChanged: () => void;
}) {
  const db = useDb();
  const [kind, setKind] = useState<Kind>('nfc_basic');
  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [label, setLabel] = useState('Counter stamp');
  const [busy, setBusy] = useState(false);
  const nfc = points.filter((p) => p.kind === 'nfc_basic');
  const screens = points.filter((p) => p.kind === 'qr_rotating');
  const outletName = (id: string) => outlets.find((o) => o.id === id)?.name ?? '';

  const add = async () => {
    setBusy(true);
    try {
      await addStampPoint(db, { outletId: outletId || (outlets[0]?.id ?? ''), kind, label });
      toast({
        title:
          kind === 'nfc_basic'
            ? 'Stamp added. Now write its tag.'
            : 'QR screen added. Now pair the device that shows it.',
        tone: 'success',
      });
      onChanged();
    } catch (e) {
      toast({ title: failure(e, 'Couldn’t add it.'), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (p: StampPoint) => {
    void setStampPointActive(db, p.id, !p.isActive).then(onChanged, (e: unknown) => {
      toast({ title: failure(e, 'Couldn’t change it.'), tone: 'danger' });
    });
  };

  return (
    <section aria-labelledby="stamps" className="flex flex-col gap-4">
      <div>
        <h2 id="stamps" className="text-xl font-semibold">
          Stamps at the counter
        </h2>
        <p className="text-ink-2">
          An NFC tag inside the stamp, written from a phone with NFC Tools. For phones without NFC,
          a QR screen: any phone, tablet or the billing screen shows a QR that changes every 30
          seconds, so a photo of it is no use later.
        </p>
      </div>

      {nfc.length === 0 && screens.length === 0 ? (
        <p className="text-ink-2">No stamps yet. Add one for each counter.</p>
      ) : (
        <ul className="flex flex-col">
          {nfc.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
              <Icon icon={Nfc} size={20} className="text-ink-2" />
              <div className="min-w-0 flex-1 basis-full sm:basis-0">
                <p className="font-medium">{p.label}</p>
                <p className="text-sm text-ink-2">
                  {outletName(p.outletId)}
                  {p.lastCounter === null
                    ? ''
                    : p.lastCounter === 1
                      ? ' · tapped once'
                      : ` · tapped ${String(p.lastCounter)} times`}
                </p>
              </div>
              {!p.isActive ? (
                <StatusPill tone="neutral">Off</StatusPill>
              ) : p.tagUid ? (
                <StatusPill tone="success">Working</StatusPill>
              ) : (
                <StatusPill tone="warning">Not tapped yet</StatusPill>
              )}
              <Button
                size="lg"
                variant="secondary"
                onClick={() => {
                  onWrite(p);
                }}
              >
                Write tag
              </Button>
              <Button
                size="lg"
                variant="ghost"
                onClick={() => {
                  toggle(p);
                }}
              >
                {p.isActive ? 'Switch off' : 'Switch on'}
              </Button>
            </li>
          ))}
          {screens.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
              <Icon icon={MonitorSmartphone} size={20} className="text-ink-2" />
              <div className="min-w-0 flex-1 basis-full sm:basis-0">
                <p className="font-medium">{p.label}</p>
                <p className="text-sm text-ink-2">{outletName(p.outletId)} · QR screen</p>
              </div>
              {!p.isActive ? (
                <StatusPill tone="neutral">Off</StatusPill>
              ) : p.displayPairedAt ? (
                <StatusPill tone="success">Paired</StatusPill>
              ) : (
                <StatusPill tone="warning">No device yet</StatusPill>
              )}
              {p.isActive ? (
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => {
                    onPair(p);
                  }}
                >
                  {p.displayPairedAt ? 'Pair another device' : 'Pair a device'}
                </Button>
              ) : null}
              {p.displayPairedAt ? (
                <Button
                  size="lg"
                  variant="ghost"
                  onClick={() => {
                    void unpairDisplay(db, p.id).then(
                      () => {
                        toast({ title: 'Unpaired. Its QR stops working now.', tone: 'success' });
                        onChanged();
                      },
                      (e: unknown) => {
                        toast({ title: failure(e, 'Couldn’t unpair it.'), tone: 'danger' });
                      },
                    );
                  }}
                >
                  Unpair
                </Button>
              ) : null}
              <Button
                size="lg"
                variant="ghost"
                onClick={() => {
                  toggle(p);
                }}
              >
                {p.isActive ? 'Switch off' : 'Switch on'}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-3">
        <Segmented
          label="Add"
          value={kind}
          options={KINDS}
          onChange={(k) => {
            setKind(k);
            setLabel(k === 'nfc_basic' ? 'Counter stamp' : 'Counter QR');
          }}
        />
        <div className="flex flex-wrap items-end gap-3">
          {outlets.length > 1 ? (
            <Select
              label="Outlet"
              value={outletId}
              options={outlets.map((o) => ({ value: o.id, label: o.name }))}
              onChange={(e) => {
                setOutletId(e.target.value);
              }}
            />
          ) : null}
          <Input
            label={kind === 'nfc_basic' ? 'Stamp name' : 'Screen name'}
            value={label}
            maxLength={40}
            onChange={(e) => {
              setLabel(e.target.value);
            }}
          />
          <Button size="lg" busy={busy} disabled={label.trim() === ''} onClick={() => void add()}>
            <Icon icon={Plus} size={18} />
            {kind === 'nfc_basic' ? 'Add NFC stamp' : 'Add QR screen'}
          </Button>
        </div>
      </div>
    </section>
  );
}
