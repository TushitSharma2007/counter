import { MODULES } from '@repo/config';
import { CreateCafe } from '@repo/db/hq';
import { Button, Icon, Input, Segmented, Switch } from '@repo/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { OutletFields } from '../components/OutletFields.tsx';
import { PeriodFields } from '../components/PeriodFields.tsx';
import { SetupLinkCard } from '../components/SetupLinkCard.tsx';
import {
  blankOutlet,
  fieldErrors,
  newPeriod,
  periodInput,
  type OutletDraftValue,
} from '../forms.ts';
import { MODULE_LABEL } from '../lib.ts';
import { href } from '../route.ts';

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-t border-line py-6 md:grid-cols-[14rem_1fr]">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint ? <p className="mt-1 text-sm text-ink-2">{hint}</p> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  );
}

/** Sign up a café: business, owner, outlets, modules and the first period, in one go. */
export function NewCafe() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [gstScheme, setGstScheme] = useState<'regular' | 'composition' | 'unregistered'>('regular');
  const [gstin, setGstin] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [outlets, setOutlets] = useState<OutletDraftValue[]>([blankOutlet()]);
  const [modules, setModules] = useState<string[]>(['pos']);
  const [period, setPeriod] = useState(() => newPeriod(null, 1));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: api.createCafe,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cafes'] });
      window.scrollTo(0, 0);
    },
  });

  const submit = () => {
    const input = {
      name,
      ownerName,
      ownerEmail: ownerEmail.trim(),
      ownerPhone: ownerPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''),
      gstScheme,
      gstin,
      modules:
        outlets.length > 1 && !modules.includes('multi_outlet')
          ? [...modules, 'multi_outlet']
          : modules,
      outlets,
      period: periodInput(period),
    };
    const parsed = CreateCafe.safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    create.mutate(input as Parameters<typeof api.createCafe>[0]);
  };

  if (create.data) {
    const done = create.data;
    return (
      <div className="flex max-w-2xl flex-col gap-6">
        <div>
          <p className="num text-sm text-ink-2">{done.customerCode}</p>
          <h1 className="font-display text-3xl font-semibold">{name} is set up</h1>
          <p className="mt-1 text-ink-2">
            Give the owner their café ID{' '}
            <span className="num font-medium text-ink">{done.customerCode}</span> for support calls.
            Next they set a password, then add the menu, staff and counter tablets from the app.
          </p>
        </div>
        <SetupLinkCard setup={done} ownerName={ownerName} cafeName={name} phone={ownerPhone} />
        <div className="flex gap-2">
          <Button variant="primary" asChild>
            <a href={href({ name: 'cafe', id: done.id })}>Open {name}</a>
          </Button>
          <Button variant="secondary" asChild>
            <a href={href({ name: 'list' })}>All cafés</a>
          </Button>
        </div>
      </div>
    );
  }

  const err = (key: string) => (errors[key] ? { error: errors[key] } : {});

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex max-w-4xl flex-col"
    >
      <h1 className="pb-2 font-display text-3xl font-semibold">New café</h1>
      <p className="pb-4 text-ink-2">
        The café gets its own ID, and the owner gets a link to set their password.
      </p>

      <Section title="Business" hint="As it should print on bills.">
        <Input
          label="Business name"
          placeholder="Bean There Café"
          value={name}
          {...err('name')}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Segmented
            label="GST"
            value={gstScheme}
            options={[
              { value: 'regular', label: 'Regular (tax invoice)' },
              { value: 'composition', label: 'Composition' },
              { value: 'unregistered', label: 'Not registered' },
            ]}
            onChange={setGstScheme}
          />
          <Input
            label="GSTIN (optional)"
            placeholder="23ABCDE1234F1Z5"
            value={gstin}
            {...err('gstin')}
            onChange={(e) => {
              setGstin(e.target.value.toUpperCase());
            }}
          />
        </div>
      </Section>

      <Section title="Owner" hint="They sign in with this email. One email runs one business.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Owner’s name"
            value={ownerName}
            {...err('ownerName')}
            onChange={(e) => {
              setOwnerName(e.target.value);
            }}
          />
          <Input
            label="Email"
            type="email"
            autoComplete="off"
            value={ownerEmail}
            {...err('ownerEmail')}
            onChange={(e) => {
              setOwnerEmail(e.target.value);
            }}
          />
          <Input
            label="Mobile (for WhatsApp)"
            prefix="+91"
            numeric
            maxLength={14}
            value={ownerPhone}
            {...err('ownerPhone')}
            onChange={(e) => {
              setOwnerPhone(e.target.value);
            }}
          />
        </div>
      </Section>

      <Section
        title="Outlets"
        hint="Each branch. The code goes on bill numbers, e.g. ARC-T1/2627/000012."
      >
        {outlets.map((outlet, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <OutletFields
                index={i}
                value={outlet}
                errors={errors}
                prefix={`outlets.${String(i)}.`}
                onChange={(next) => {
                  setOutlets(outlets.map((o, j) => (j === i ? next : o)));
                }}
              />
            </div>
            {outlets.length > 1 ? (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove outlet ${String(i + 1)}`}
                className="mt-7"
                onClick={() => {
                  setOutlets(outlets.filter((_, j) => j !== i));
                }}
              >
                <Icon icon={X} size={16} />
              </Button>
            ) : null}
          </div>
        ))}
        {errors.outlets ? <p className="text-sm text-danger">{errors.outlets}</p> : null}
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => {
            setOutlets([...outlets, blankOutlet()]);
          }}
        >
          <Icon icon={Plus} size={16} />
          Add another outlet
        </Button>
      </Section>

      <Section title="Modules" hint="What this café pays for. Change any time.">
        <div className="flex flex-wrap gap-x-8">
          {MODULES.map((m) => (
            <Switch
              key={m}
              label={MODULE_LABEL[m] ?? m}
              text={MODULE_LABEL[m] ?? m}
              checked={modules.includes(m) || (m === 'multi_outlet' && outlets.length > 1)}
              disabled={m === 'multi_outlet' && outlets.length > 1}
              onChange={(on) => {
                setModules(on ? [...modules, m] : modules.filter((x) => x !== m));
              }}
            />
          ))}
        </div>
        {errors.modules ? <p className="text-sm text-danger">{errors.modules}</p> : null}
      </Section>

      <Section title="First period" hint="The price you agreed with them. A trial is ₹0.">
        <PeriodFields value={period} onChange={setPeriod} errors={errors} prefix="period." />
      </Section>

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-line bg-canvas py-4">
        <Button type="submit" variant="accent" busy={create.isPending}>
          Create café
        </Button>
        {Object.keys(errors).length > 0 ? (
          <p className="text-sm text-danger">Some fields need a look.</p>
        ) : null}
        {create.isError ? <p className="text-sm text-danger">{create.error.message}</p> : null}
      </div>
    </form>
  );
}
