import { MODULES } from '@repo/config';
import {
  OutletDraft,
  PeriodInput,
  UpdateCafe,
  type CafeDetail,
  type Period,
  type SetupLink,
} from '@repo/db/hq';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  formatINR,
  Icon,
  Input,
  Segmented,
  StatusPill,
  Switch,
  Table,
  TBody,
  Td,
  Th,
  THead,
  toast,
  Tr,
} from '@repo/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { OutletFields } from '../components/OutletFields.tsx';
import { PeriodFields } from '../components/PeriodFields.tsx';
import { CafeHazriBlock } from '../components/CafeHazriBlock.tsx';
import { CafeSheetsBlock } from '../components/CafeSheetsBlock.tsx';
import { SetupLinkCard } from '../components/SetupLinkCard.tsx';
import {
  blankOutlet,
  fieldErrors,
  newPeriod,
  periodDraft,
  periodInput,
  type OutletDraftValue,
  type PeriodDraft,
} from '../forms.ts';
import {
  formatDate,
  METHOD_LABEL,
  MODULE_LABEL,
  since,
  STATE,
  subscriptionLine,
  todayIst,
} from '../lib.ts';
import { href } from '../route.ts';

function Block({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 border-b border-line-strong pb-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CafePage({ id }: { id: string }) {
  const cafe = useQuery({ queryKey: ['cafe', id], queryFn: () => api.cafe(id) });

  return (
    <div className="flex flex-col gap-6">
      <a
        href={href({ name: 'list' })}
        className="flex items-center gap-1.5 self-start text-sm font-medium text-ink-2"
      >
        <Icon icon={ArrowLeft} size={16} />
        All cafés
      </a>
      {cafe.isPending ? <p className="text-ink-2">Loading…</p> : null}
      {cafe.isError ? <p className="text-danger">{cafe.error.message}</p> : null}
      {cafe.data ? <Cafe cafe={cafe.data} /> : null}
    </div>
  );
}

function Cafe({ cafe }: { cafe: CafeDetail }) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['cafe', cafe.id] });
    void queryClient.invalidateQueries({ queryKey: ['cafes'] });
  };
  const [editing, setEditing] = useState<PeriodDraft>();
  const [addingOutlet, setAddingOutlet] = useState(false);
  const owner = cafe.people.find((p) => p.role === 'owner');
  const state = STATE[cafe.subscription.state];
  const latestEnd = cafe.periods[0]?.endsOn ?? null;

  const remove = useMutation({
    mutationFn: (period: Period) => api.deletePeriod(cafe.id, period.id),
    onSuccess: refresh,
    onError: (e) => {
      toast({ title: 'Couldn’t delete', description: e.message, tone: 'danger' });
    },
  });

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="num text-sm text-ink-2">
            {cafe.customerCode} · since {formatDate(cafe.createdAt)}
          </p>
          <h1 className="font-display text-3xl font-semibold">{cafe.name}</h1>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusPill tone={state.tone}>{state.label}</StatusPill>
          <p className="text-sm text-ink-2">{subscriptionLine(cafe.subscription)}</p>
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-10">
          <Block
            title="Subscription"
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditing(newPeriod(latestEnd, 1));
                }}
              >
                <Icon icon={Plus} size={16} />
                {cafe.periods.length > 0 ? 'Renew' : 'Add period'}
              </Button>
            }
          >
            {cafe.periods.length === 0 ? (
              <p className="text-ink-2">No periods yet. Until you add one, nothing locks.</p>
            ) : (
              <Table aria-label="Subscription periods">
                <THead>
                  <Tr>
                    <Th>Period</Th>
                    <Th numeric>Price</Th>
                    <Th>Payment</Th>
                    <Th>Note</Th>
                    <Th />
                  </Tr>
                </THead>
                <TBody>
                  {cafe.periods.map((p) => (
                    <Tr key={p.id}>
                      <Td className="whitespace-nowrap">
                        {formatDate(p.startsOn)} – {formatDate(p.endsOn)}
                      </Td>
                      <Td numeric>{p.amountPaise === 0 ? 'Free' : formatINR(p.amountPaise)}</Td>
                      <Td>
                        {p.paidOn ? (
                          <span className="text-sm">
                            Paid {formatDate(p.paidOn)} · {p.method ? METHOD_LABEL[p.method] : ''}
                            {p.reference ? (
                              <span className="block text-ink-2">{p.reference}</span>
                            ) : null}
                          </span>
                        ) : p.amountPaise > 0 ? (
                          <StatusPill tone="danger" className="!h-6">
                            Due
                          </StatusPill>
                        ) : (
                          <span className="text-sm text-ink-2">—</span>
                        )}
                      </Td>
                      <Td className="text-sm text-ink-2">{p.note}</Td>
                      <Td className="whitespace-nowrap text-right">
                        {!p.paidOn && p.amountPaise > 0 ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditing({ ...periodDraft(p), paid: true, paidOn: todayIst() });
                            }}
                          >
                            Mark paid
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditing(periodDraft(p));
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-danger"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete ${formatDate(p.startsOn)} – ${formatDate(p.endsOn)}?`,
                              )
                            )
                              remove.mutate(p);
                          }}
                        >
                          Delete
                        </Button>
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Block>

          <Block
            title="Outlets"
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setAddingOutlet(true);
                }}
              >
                <Icon icon={Plus} size={16} />
                Add outlet
              </Button>
            }
          >
            <Table aria-label="Outlets">
              <THead>
                <Tr>
                  <Th>Outlet</Th>
                  <Th>Code</Th>
                  <Th>UPI ID</Th>
                  <Th numeric>Tablets</Th>
                  <Th numeric>Bills, 30 days</Th>
                </Tr>
              </THead>
              <TBody>
                {cafe.outlets.map((o) => (
                  <Tr key={o.id} className={cx(!o.isActive && 'text-ink-3')}>
                    <Td>
                      <span className="font-medium">{o.name}</span>
                      {o.city ? <span className="text-ink-2"> · {o.city}</span> : null}
                      {!o.isActive ? <span className="text-sm"> (closed)</span> : null}
                    </Td>
                    <Td className="num">{o.code}</Td>
                    <Td className="text-sm">
                      {o.upiVpa ?? <span className="text-ink-3">Not set</span>}
                    </Td>
                    <Td numeric>{o.tablets}</Td>
                    <Td numeric>{o.bills30}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Block>

          <Block title="People">
            <Table aria-label="People">
              <THead>
                <Tr>
                  <Th>Name</Th>
                  <Th>Role</Th>
                  <Th>Sign-in</Th>
                  <Th>Last signed in</Th>
                </Tr>
              </THead>
              <TBody>
                {cafe.people.map((p) => (
                  <Tr key={p.membershipId} className={cx(!p.isActive && 'text-ink-3')}>
                    <Td className="font-medium">{p.name}</Td>
                    <Td className="capitalize">{p.isActive ? p.role : `${p.role} (removed)`}</Td>
                    <Td className="text-sm">{p.email ?? 'PIN only'}</Td>
                    <Td className="text-sm text-ink-2">
                      {p.lastSignInAt ? since(p.lastSignInAt) : 'Never'}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Block>
        </div>

        <aside className="flex flex-col gap-10">
          {owner ? <OwnerAccess cafe={cafe} owner={owner} /> : null}
          <Details cafe={cafe} onSaved={refresh} />
          <CafeSheetsBlock cafeId={cafe.id} />
          <CafeHazriBlock cafeId={cafe.id} />
        </aside>
      </div>

      <PeriodDialog
        cafeId={cafe.id}
        draft={editing}
        onClose={() => {
          setEditing(undefined);
        }}
        onSaved={() => {
          setEditing(undefined);
          refresh();
        }}
      />
      <OutletDialog
        cafeId={cafe.id}
        open={addingOutlet}
        onClose={() => {
          setAddingOutlet(false);
        }}
        onSaved={() => {
          setAddingOutlet(false);
          refresh();
        }}
      />
    </>
  );
}

function OwnerAccess({ cafe, owner }: { cafe: CafeDetail; owner: CafeDetail['people'][number] }) {
  const [setup, setSetup] = useState<SetupLink>();
  const link = useMutation({
    mutationFn: () => api.setupLink(cafe.id),
    onSuccess: setSetup,
    onError: (e) => {
      toast({ title: 'Couldn’t make a link', description: e.message, tone: 'danger' });
    },
  });
  return (
    <Block title="Owner">
      <div>
        <p className="font-medium">{owner.name}</p>
        <p className="text-sm text-ink-2">{owner.email}</p>
        {owner.phone ? <p className="num text-sm text-ink-2">{owner.phone}</p> : null}
        <p className="mt-1 text-sm text-ink-2">
          {owner.lastSignInAt
            ? `Last signed in ${since(owner.lastSignInAt)}`
            : 'Hasn’t signed in yet'}
        </p>
      </div>
      {setup ? (
        <SetupLinkCard
          setup={setup}
          ownerName={owner.name}
          cafeName={cafe.name}
          phone={owner.phone}
        />
      ) : (
        <Button
          size="sm"
          variant="secondary"
          busy={link.isPending}
          className="self-start"
          onClick={() => {
            link.mutate();
          }}
        >
          New sign-in link
        </Button>
      )}
    </Block>
  );
}

function Details({ cafe, onSaved }: { cafe: CafeDetail; onSaved: () => void }) {
  const [name, setName] = useState(cafe.name);
  const [gstScheme, setGstScheme] = useState(cafe.gstScheme);
  const [gstin, setGstin] = useState(cafe.gstin ?? '');
  const [modules, setModules] = useState(
    cafe.modules.filter((m) => (MODULES as readonly string[]).includes(m)),
  );
  const [grace, setGrace] = useState(String(cafe.graceDays));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (input: UpdateCafe) => api.updateCafe(cafe.id, input),
    onSuccess: () => {
      toast({ title: 'Saved', tone: 'success' });
      onSaved();
    },
    onError: (e) => {
      toast({ title: 'Couldn’t save', description: e.message, tone: 'danger' });
    },
  });

  return (
    <Block title="Details">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const input = { name, gstScheme, gstin, modules, graceDays: Number(grace) };
          const parsed = UpdateCafe.safeParse(input);
          if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            return;
          }
          setErrors({});
          save.mutate(input as UpdateCafe);
        }}
      >
        <Input
          label="Business name"
          value={name}
          {...(errors.name ? { error: errors.name } : {})}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Segmented
          label="GST"
          value={gstScheme}
          options={[
            { value: 'regular', label: 'Regular' },
            { value: 'composition', label: 'Composition' },
            { value: 'unregistered', label: 'Not registered' },
          ]}
          onChange={setGstScheme}
        />
        <Input
          label="GSTIN"
          value={gstin}
          {...(errors.gstin ? { error: errors.gstin } : {})}
          onChange={(e) => {
            setGstin(e.target.value.toUpperCase());
          }}
        />
        <fieldset className="flex flex-col">
          <legend className="text-sm font-medium text-ink-2">Modules</legend>
          {MODULES.map((m) => (
            <Switch
              key={m}
              label={MODULE_LABEL[m] ?? m}
              text={MODULE_LABEL[m] ?? m}
              checked={modules.includes(m)}
              onChange={(on) => {
                setModules(on ? [...modules, m] : modules.filter((x) => x !== m));
              }}
            />
          ))}
          {errors.modules ? <p className="text-sm text-danger">{errors.modules}</p> : null}
        </fieldset>
        <Input
          label="Grace days after a period ends"
          hint="Then menu, staff and reports lock. Billing never does."
          numeric
          value={grace}
          {...(errors.graceDays ? { error: '0 to 60 days' } : {})}
          onChange={(e) => {
            setGrace(e.target.value.replace(/\D/g, ''));
          }}
        />
        <Button
          type="submit"
          size="sm"
          variant="primary"
          busy={save.isPending}
          className="self-start"
        >
          Save details
        </Button>
      </form>
    </Block>
  );
}

function PeriodDialog({
  cafeId,
  draft,
  onClose,
  onSaved,
}: {
  cafeId: string;
  draft: PeriodDraft | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={draft !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {draft ? (
        <PeriodForm key={draft.id ?? 'new'} cafeId={cafeId} initial={draft} onSaved={onSaved} />
      ) : null}
    </Dialog>
  );
}

function PeriodForm({
  cafeId,
  initial,
  onSaved,
}: {
  cafeId: string;
  initial: PeriodDraft;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (input: PeriodInput) => api.savePeriod(cafeId, input),
    onSuccess: () => {
      toast({ title: initial.id ? 'Period updated' : 'Period added', tone: 'success' });
      onSaved();
    },
    onError: (e) => {
      setErrors({ form: e.message });
    },
  });
  const submit = () => {
    const input = periodInput(draft);
    const parsed = PeriodInput.safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    save.mutate(input);
  };
  return (
    <DialogContent
      title={initial.id ? 'Edit period' : 'Add a period'}
      size="lg"
      footer={
        <div className="flex items-center gap-3">
          {errors.form ? <p className="text-sm text-danger">{errors.form}</p> : null}
          <Button variant="accent" busy={save.isPending} onClick={submit}>
            {initial.id ? 'Save period' : 'Add period'}
          </Button>
        </div>
      }
    >
      <PeriodFields value={draft} onChange={setDraft} errors={errors} />
    </DialogContent>
  );
}

function OutletDialog({
  cafeId,
  open,
  onClose,
  onSaved,
}: {
  cafeId: string;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? <OutletForm cafeId={cafeId} onSaved={onSaved} /> : null}
    </Dialog>
  );
}

function OutletForm({ cafeId, onSaved }: { cafeId: string; onSaved: () => void }) {
  const [outlet, setOutlet] = useState<OutletDraftValue>(blankOutlet);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => api.addOutlet(cafeId, outlet),
    onSuccess: () => {
      toast({ title: 'Outlet added', tone: 'success' });
      onSaved();
    },
    onError: (e) => {
      setErrors({ form: e.message });
    },
  });
  return (
    <DialogContent
      title="Add an outlet"
      size="lg"
      footer={
        <div className="flex items-center gap-3">
          {errors.form ? <p className="text-sm text-danger">{errors.form}</p> : null}
          <Button
            variant="accent"
            busy={save.isPending}
            onClick={() => {
              const parsed = OutletDraft.safeParse(outlet);
              if (!parsed.success) {
                setErrors(fieldErrors(parsed.error));
                return;
              }
              save.mutate();
            }}
          >
            Add outlet
          </Button>
        </div>
      }
    >
      <OutletFields value={outlet} onChange={setOutlet} errors={errors} />
    </DialogContent>
  );
}
