import {
  MaterialInput,
  saveMaterial,
  saveVendor,
  UNITS,
  VendorInput,
  type Material,
  type Unit,
  type Vendor,
} from '@repo/db';
import { Button, Dialog, DialogContent, Input, Segmented } from '@repo/ui';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { bigUnit, fromBig, toBig } from '../lib/units.ts';

const UNIT_LABEL: Record<Unit, string> = {
  g: 'Weight (g, kg)',
  ml: 'Volume (ml, L)',
  pc: 'Pieces',
};

/** A raw material: name, how it's measured, and when to warn that it's running low. */
export function MaterialDialog({
  material,
  orgId,
  onClose,
  onSaved,
  made,
}: {
  /** null: a new one. undefined: closed. */
  material: Material | null | undefined;
  /** A new one starts as made here (the Preparation tab). */
  made?: boolean;
  orgId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={material !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {material !== undefined ? (
        <MaterialBody
          key={material?.id ?? 'new'}
          material={material}
          startMade={made === true}
          orgId={orgId}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

function MaterialBody({
  material,
  orgId,
  onSaved,
  startMade,
}: {
  startMade: boolean;
  material: Material | null;
  orgId: string;
  onSaved: () => void;
}) {
  const [name, setName] = useState(material?.name ?? '');
  const [unit, setUnit] = useState<Unit>(material?.unit ?? 'g');
  const [low, setLow] = useState(material ? String(toBig(material.lowStockAt, material.unit)) : '');
  const [made, setMade] = useState<'bought' | 'made'>(
    material?.batchYield != null || (!material && startMade) ? 'made' : 'bought',
  );
  const [batch, setBatch] = useState(
    material?.batchYield != null ? String(toBig(material.batchYield, material.unit)) : '',
  );
  const [cup, setCup] = useState<'no' | 'yes'>(material?.isCup ? 'yes' : 'no');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = () => {
    const input = {
      ...(material ? { id: material.id } : {}),
      orgId,
      name,
      unit,
      lowStockAt: fromBig(Number(low || '0'), unit),
      batchYield: made === 'made' ? fromBig(Number(batch || '0'), unit) : null,
      isCup: unit === 'pc' && cup === 'yes',
    };
    const parsed = MaterialInput.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setBusy(true);
    saveMaterial(db, input).then(onSaved, (e: unknown) => {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Couldn’t save.');
    });
  };

  return (
    <DialogContent
      title={material ? `Edit ${material.name}` : 'Add a material'}
      footer={
        <>
          {error ? <p className="mr-auto text-sm text-danger">{error}</p> : null}
          <Button variant="accent" busy={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Name"
          placeholder="e.g. Coffee beans, Full cream milk, 250 ml cup"
          maxLength={60}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Segmented
          label="Measured by"
          value={unit}
          options={UNITS.map((u) => ({ value: u, label: UNIT_LABEL[u] }))}
          onChange={setUnit}
        />
        {unit === 'pc' ? (
          <Segmented
            label="Is it a cup?"
            value={cup}
            options={[
              { value: 'no', label: 'No' },
              { value: 'yes', label: 'Yes, a cup' },
            ]}
            onChange={setCup}
          />
        ) : null}
        {unit === 'pc' && cup === 'yes' ? (
          <p className="text-sm text-ink-2">
            Staff count cups at opening and closing, and each drink takes the cup in its recipe. The
            outlet’s sheet shows both on its Cups tab.
          </p>
        ) : null}
        <Input
          label={`Warn when stock falls to (${bigUnit(unit)})`}
          numeric
          inputMode="decimal"
          placeholder="e.g. 2"
          value={low}
          onChange={(e) => {
            setLow(e.target.value.replace(/[^\d.]/g, ''));
          }}
        />
        <Segmented
          label="Where it comes from"
          value={made}
          options={[
            { value: 'bought', label: 'Bought' },
            { value: 'made', label: 'Made here' },
          ]}
          onChange={setMade}
        />
        {made === 'made' ? (
          <Input
            label={`One batch makes (${bigUnit(unit)})`}
            numeric
            inputMode="decimal"
            placeholder="e.g. 2"
            value={batch}
            onChange={(e) => {
              setBatch(e.target.value.replace(/[^\d.]/g, ''));
            }}
          />
        ) : null}
        <p className="text-sm text-ink-2">
          {made === 'made'
            ? 'Cold brew, syrups, sweet foam: give it a batch recipe, then record each batch you make. Its cost comes from what the batch uses.'
            : 'Its cost is set from what you pay when you record a purchase.'}
        </p>
      </div>
    </DialogContent>
  );
}

/** Someone the café buys from. */
export function VendorDialog({
  vendor,
  orgId,
  onClose,
  onSaved,
}: {
  vendor: Vendor | null | undefined;
  orgId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={vendor !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {vendor !== undefined ? (
        <VendorBody key={vendor?.id ?? 'new'} vendor={vendor} orgId={orgId} onSaved={onSaved} />
      ) : null}
    </Dialog>
  );
}

function VendorBody({
  vendor,
  orgId,
  onSaved,
}: {
  vendor: Vendor | null;
  orgId: string;
  onSaved: () => void;
}) {
  const [name, setName] = useState(vendor?.name ?? '');
  const [phone, setPhone] = useState(vendor?.phone ?? '');
  const [gstin, setGstin] = useState(vendor?.gstin ?? '');
  const [note, setNote] = useState(vendor?.note ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = () => {
    const input = { ...(vendor ? { id: vendor.id } : {}), orgId, name, phone, gstin, note };
    const parsed = VendorInput.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setBusy(true);
    saveVendor(db, input).then(onSaved, (e: unknown) => {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Couldn’t save.');
    });
  };

  return (
    <DialogContent
      title={vendor ? `Edit ${vendor.name}` : 'Add a vendor'}
      footer={
        <>
          {error ? <p className="mr-auto text-sm text-danger">{error}</p> : null}
          <Button variant="accent" busy={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Name"
          placeholder="e.g. Sanchi Dairy"
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Input
          label="Phone (optional)"
          inputMode="tel"
          maxLength={20}
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
          }}
        />
        <Input
          label="GSTIN (optional)"
          value={gstin}
          onChange={(e) => {
            setGstin(e.target.value.toUpperCase());
          }}
        />
        <Input
          label="Note (optional)"
          maxLength={200}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </div>
    </DialogContent>
  );
}
