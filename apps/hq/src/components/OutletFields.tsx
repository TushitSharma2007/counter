import { Input } from '@repo/ui';
import type { OutletDraftValue } from '../forms.ts';

/** One outlet's name, bill code, city and UPI ID. */
export function OutletFields({
  value,
  onChange,
  errors,
  prefix = '',
  index,
}: {
  value: OutletDraftValue;
  onChange: (next: OutletDraftValue) => void;
  errors: Record<string, string>;
  prefix?: string;
  index?: number;
}) {
  const n = index === undefined ? '' : ` ${String(index + 1)}`;
  const err = (field: string) => {
    const message = errors[`${prefix}${field}`];
    return message ? { error: message } : {};
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1.4fr_2fr] [&>*]:min-w-0">
      <Input
        label={`Outlet${n} name`}
        placeholder="Arera Colony"
        value={value.name}
        {...err('name')}
        onChange={(e) => {
          onChange({ ...value, name: e.target.value });
        }}
      />
      <Input
        label="Bill code"
        hint="On bill numbers"
        placeholder="ARC"
        maxLength={6}
        value={value.code}
        {...err('code')}
        onChange={(e) => {
          onChange({ ...value, code: e.target.value.toUpperCase() });
        }}
      />
      <Input
        label="City"
        placeholder="Bhopal"
        value={value.city}
        {...err('city')}
        onChange={(e) => {
          onChange({ ...value, city: e.target.value });
        }}
      />
      <Input
        label="UPI ID (optional)"
        placeholder="cafe@okhdfcbank"
        value={value.upiVpa}
        {...err('upiVpa')}
        onChange={(e) => {
          onChange({ ...value, upiVpa: e.target.value });
        }}
      />
    </div>
  );
}
