import {
  fetchBillingContext,
  fetchMenu,
  fetchStock,
  getMe,
  listManagedOutlets,
  listMaterials,
  listMovements,
  listPurchases,
  listRecipeLines,
  listVendors,
  setMaterialActive,
  type Material,
  type MovementKind,
  type Vendor,
} from '@repo/db';
import { businessDate } from '@repo/pos-core';
import {
  Button,
  cx,
  formatINR,
  Icon,
  Select,
  StatusPill,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, ArrowRightLeft, ClipboardCheck, PackagePlus, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { RecipeDialog, type RecipeTarget } from '../inventory/RecipeDialog.tsx';
import { MaterialDialog, VendorDialog } from '../inventory/SetupDialogs.tsx';
import { StockDialog, type StockMode } from '../inventory/StockDialog.tsx';
import { downloadCsv } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { ago } from '../lib/time.ts';
import { costLabel, formatQty, recipeCost, toBig } from '../lib/units.ts';

// Inventory (CLAUDE.md §5 item 7). PC first. Owners set up materials and recipes; owners and
// managers buy, count, waste and move stock at their outlets.
export const Route = createFileRoute('/inventory')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: InventoryPage,
});

const KIND: Record<MovementKind, string> = {
  opening: 'Opening stock',
  purchase: 'Purchase',
  sale: 'Sold',
  void: 'Bill voided',
  wastage: 'Wastage',
  count: 'Stock count',
  transfer_in: 'Received',
  transfer_out: 'Sent',
};
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function InventoryPage() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const first = outlets.data?.[0];
  const orgId = first?.orgId ?? '';
  const isOwner = me.data?.role === 'owner';
  const [outletId, setOutletId] = useState('');
  const outlet = outletId !== '' ? outletId : (first?.id ?? '');
  const context = useQuery({
    queryKey: ['billing-context', first?.id],
    enabled: Boolean(first),
    queryFn: () => fetchBillingContext(db, first?.id ?? ''),
  });
  const today = businessDate(new Date().toISOString(), context.data?.org.dayCloseHour ?? 4);

  const materials = useQuery({
    queryKey: ['materials', orgId],
    enabled: orgId !== '',
    queryFn: () => listMaterials(db, orgId),
  });
  const vendors = useQuery({
    queryKey: ['vendors', orgId],
    enabled: orgId !== '',
    queryFn: () => listVendors(db, orgId),
  });
  const stock = useQuery({
    queryKey: ['stock', orgId],
    enabled: orgId !== '',
    queryFn: () => fetchStock(db, orgId),
  });
  const recipes = useQuery({
    queryKey: ['recipes', orgId],
    enabled: orgId !== '',
    queryFn: () => listRecipeLines(db, orgId),
  });
  const menu = useQuery({
    queryKey: ['menu-all', orgId],
    enabled: orgId !== '',
    queryFn: () => fetchMenu(db, { orgId }),
  });
  const movements = useQuery({
    queryKey: ['movements', orgId, outlet],
    enabled: orgId !== '' && outlet !== '',
    queryFn: () => listMovements(db, { orgId, outletId: outlet }),
  });
  const purchases = useQuery({
    queryKey: ['purchases', orgId, outlet],
    enabled: orgId !== '' && outlet !== '',
    queryFn: () => listPurchases(db, { orgId, outletId: outlet }),
  });
  const refresh = () => {
    for (const key of ['materials', 'vendors', 'stock', 'recipes', 'movements', 'purchases', 'pnl'])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const [stockMode, setStockMode] = useState<StockMode>();
  const [editMaterial, setEditMaterial] = useState<Material | null>();
  const [editVendor, setEditVendor] = useState<Vendor | null>();
  const [recipeFor, setRecipeFor] = useState<RecipeTarget>();

  const here = (stock.data ?? []).filter((s) => s.outletId === outlet);
  const low = here.filter((s) => s.isLow && s.lowStockAt > 0);
  const value = here.reduce((s, r) => s + Math.max(0, r.valuePaise), 0);
  const costs = new Map((materials.data ?? []).map((m) => [m.id, m.costPaisePerUnit]));
  const lines = recipes.data ?? [];
  const linesFor = (t: RecipeTarget['target']) =>
    lines.filter((l) =>
      'modifierId' in t
        ? l.modifierId === t.modifierId
        : l.itemId === t.itemId && l.variantId === t.variantId,
    );
  const outletName = (id: string) => outlets.data?.find((o) => o.id === id)?.name ?? '';
  const groups = Object.values(menu.data?.modifierGroups ?? {});

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          className="flex h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          My outlets
        </Link>
        <span className="ml-2 font-display text-lg font-semibold">Inventory</span>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Outlet"
            hideLabel
            value={outlet}
            options={(outlets.data ?? []).map((o) => ({ value: o.id, label: o.name }))}
            onChange={(e) => {
              setOutletId(e.target.value);
            }}
            className="w-64"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="md"
              variant="accent"
              onClick={() => {
                setStockMode('purchase');
              }}
            >
              <Icon icon={PackagePlus} size={18} />
              Purchase
            </Button>
            <Button
              size="md"
              onClick={() => {
                setStockMode('count');
              }}
            >
              <Icon icon={ClipboardCheck} size={18} />
              Count
            </Button>
            <Button
              size="md"
              onClick={() => {
                setStockMode('wastage');
              }}
            >
              <Icon icon={Trash2} size={18} />
              Wastage
            </Button>
            {(outlets.data?.length ?? 0) > 1 ? (
              <Button
                size="md"
                onClick={() => {
                  setStockMode('transfer');
                }}
              >
                <Icon icon={ArrowRightLeft} size={18} />
                Transfer
              </Button>
            ) : null}
          </div>
        </div>

        <Tabs defaultValue="stock" className="flex flex-col gap-4">
          <div className="overflow-x-auto">
            <TabsList>
              <TabsTrigger value="stock">
                Stock{low.length > 0 ? ` (${String(low.length)} low)` : ''}
              </TabsTrigger>
              <TabsTrigger value="recipes">Recipes</TabsTrigger>
              <TabsTrigger value="materials">Materials</TabsTrigger>
              <TabsTrigger value="purchases">Purchases</TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="stock">
            <div className="flex flex-col gap-3">
              <p className="num text-ink-2">
                {outletName(outlet)} · stock worth{' '}
                <span className="font-semibold text-ink">{formatINR(value)}</span> at cost
                {low.length > 0 ? ` · ${String(low.length)} running low` : ''}
              </p>
              {here.length === 0 ? (
                <p className="py-6 text-ink-2">
                  No materials yet.{' '}
                  {isOwner
                    ? 'Add them in Materials, then record a purchase.'
                    : 'Ask the owner to add them.'}
                </p>
              ) : (
                <Table aria-label="Stock">
                  <THead>
                    <Tr>
                      <Th>Material</Th>
                      <Th numeric>In stock</Th>
                      <Th numeric>Warn at</Th>
                      <Th numeric>Cost</Th>
                      <Th numeric>Value</Th>
                      <Th>Last change</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {[...here]
                      .sort(
                        (a, b) =>
                          Number(b.isLow && b.lowStockAt > 0) - Number(a.isLow && a.lowStockAt > 0),
                      )
                      .map((s) => (
                        <Tr key={s.materialId}>
                          <Td className="font-medium">
                            {s.name}
                            {s.isLow && s.lowStockAt > 0 ? (
                              <StatusPill tone="danger" className="ml-2 !h-6">
                                {s.qty <= 0 ? 'Out' : 'Low'}
                              </StatusPill>
                            ) : null}
                          </Td>
                          <Td numeric className={cx(s.qty < 0 && 'text-danger')}>
                            {formatQty(s.qty, s.unit)}
                          </Td>
                          <Td numeric className="text-ink-2">
                            {s.lowStockAt > 0 ? formatQty(s.lowStockAt, s.unit) : '—'}
                          </Td>
                          <Td numeric className="text-ink-2">
                            {costLabel(s.costPaisePerUnit, s.unit)}
                          </Td>
                          <Td numeric>{formatINR(Math.max(0, s.valuePaise))}</Td>
                          <Td className="text-sm text-ink-2">
                            {s.lastAt ? ago(s.lastAt) : 'Never'}
                          </Td>
                        </Tr>
                      ))}
                  </TBody>
                </Table>
              )}
              {here.some((s) => s.qty < 0) ? (
                <p className="text-sm text-ink-2">
                  Below zero means more was sold than was recorded in. Record the purchase or do a
                  stock count.
                </p>
              ) : null}
            </div>
          </TabsContent>

          <TabsContent value="recipes">
            <div className="flex flex-col gap-4">
              <p className="text-ink-2">
                What each item uses. When a bill syncs, these come out of that outlet&rsquo;s stock.
                {isOwner ? '' : ' Only the owner can change recipes.'}
              </p>
              <Table aria-label="Recipes">
                <THead>
                  <Tr>
                    <Th>Item</Th>
                    <Th>Uses</Th>
                    <Th numeric>Cost</Th>
                    <Th numeric>Price</Th>
                    <Th numeric>Margin</Th>
                  </Tr>
                </THead>
                <TBody>
                  {(menu.data?.items ?? []).flatMap((item) => {
                    const targets = [
                      {
                        title: item.variants.length > 0 ? `${item.name} (all sizes)` : item.name,
                        pricePaise: item.basePricePaise,
                        target: { itemId: item.id, variantId: null },
                      },
                      ...item.variants.map((v) => ({
                        title: `${item.name} (${v.name})`,
                        pricePaise: v.basePricePaise,
                        target: { itemId: item.id, variantId: v.id },
                      })),
                    ];
                    return targets.map((t) => {
                      const own = linesFor(t.target);
                      // A size without its own recipe uses the item's.
                      const used =
                        own.length > 0 || t.target.variantId === null
                          ? own
                          : linesFor(targets[0]?.target ?? t.target);
                      const cost = recipeCost(used, costs);
                      return (
                        <Tr key={`${item.id}-${t.target.variantId ?? 'base'}`}>
                          <Td>
                            <button
                              type="button"
                              disabled={!isOwner}
                              onClick={() => {
                                setRecipeFor(t);
                              }}
                              className="text-left font-medium underline-offset-4 enabled:hover:underline"
                            >
                              {t.title}
                            </button>
                          </Td>
                          <Td className="text-sm text-ink-2">
                            {used.length === 0
                              ? 'No recipe'
                              : used
                                  .map((l) => {
                                    const m = materials.data?.find((x) => x.id === l.materialId);
                                    return m ? `${m.name} ${formatQty(l.qty, m.unit)}` : '';
                                  })
                                  .join(', ')}
                            {own.length === 0 && used.length > 0 ? ' (as all sizes)' : ''}
                          </Td>
                          <Td numeric>
                            {used.length > 0 ? formatINR(cost, { decimals: 'always' }) : '—'}
                          </Td>
                          <Td numeric>{formatINR(t.pricePaise)}</Td>
                          <Td numeric>
                            {used.length > 0 && t.pricePaise > 0
                              ? `${String(Math.round((1 - cost / t.pricePaise) * 100))}%`
                              : '—'}
                          </Td>
                        </Tr>
                      );
                    });
                  })}
                </TBody>
              </Table>
              {groups.length > 0 ? (
                <section aria-label="Add-on recipes" className="flex flex-col gap-2">
                  <h2 className="font-semibold">Add-ons</h2>
                  <ul className="flex flex-wrap gap-2">
                    {groups.flatMap((g) =>
                      g.options.map((o) => {
                        const own = linesFor({ modifierId: o.id });
                        return (
                          <li key={o.id}>
                            <button
                              type="button"
                              disabled={!isOwner}
                              onClick={() => {
                                setRecipeFor({
                                  title: o.name,
                                  pricePaise: o.pricePaise,
                                  target: { modifierId: o.id },
                                });
                              }}
                              className="h-10 rounded-md border border-line-strong bg-surface px-3 text-sm enabled:active:bg-sunken"
                            >
                              {o.name}
                              <span className="ml-2 text-ink-2">
                                {own.length > 0
                                  ? formatINR(recipeCost(own, costs), { decimals: 'always' })
                                  : 'No recipe'}
                              </span>
                            </button>
                          </li>
                        );
                      }),
                    )}
                  </ul>
                </section>
              ) : null}
            </div>
          </TabsContent>

          <TabsContent value="materials">
            <div className="flex flex-col gap-3">
              {isOwner ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="self-start"
                  onClick={() => {
                    setEditMaterial(null);
                  }}
                >
                  <Icon icon={Plus} size={16} />
                  Add material
                </Button>
              ) : null}
              <Table aria-label="Materials">
                <THead>
                  <Tr>
                    <Th>Material</Th>
                    <Th>Measured in</Th>
                    <Th numeric>Cost</Th>
                    <Th numeric>Warn at</Th>
                    <Th />
                  </Tr>
                </THead>
                <TBody>
                  {(materials.data ?? []).map((m) => (
                    <Tr key={m.id} className={cx(!m.isActive && 'text-ink-3')}>
                      <Td className="font-medium">{m.name}</Td>
                      <Td>{m.unit === 'g' ? 'Weight' : m.unit === 'ml' ? 'Volume' : 'Pieces'}</Td>
                      <Td numeric>{costLabel(m.costPaisePerUnit, m.unit)}</Td>
                      <Td numeric>{m.lowStockAt > 0 ? formatQty(m.lowStockAt, m.unit) : '—'}</Td>
                      <Td className="text-right whitespace-nowrap">
                        {isOwner ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditMaterial(m);
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                void setMaterialActive(db, m.id, !m.isActive).then(refresh);
                              }}
                            >
                              {m.isActive ? 'Stop using' : 'Use again'}
                            </Button>
                          </>
                        ) : null}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="purchases">
            <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
              <section aria-label="Purchases" className="flex flex-col gap-2">
                <h2 className="font-semibold">Purchases at {outletName(outlet)}</h2>
                {purchases.data?.length === 0 ? (
                  <p className="py-4 text-ink-2">
                    No purchases yet. Record one with Purchase above.
                  </p>
                ) : null}
                <ul>
                  {(purchases.data ?? []).map((p) => (
                    <li
                      key={p.id}
                      className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0"
                    >
                      <span>
                        <span className="font-medium">{p.vendorName ?? 'No vendor'}</span>
                        <span className="block text-sm text-ink-2">
                          {dayFmt.format(new Date(`${p.purchasedOn}T00:00:00Z`))}
                          {p.invoiceRef ? ` · bill ${p.invoiceRef}` : ''}
                        </span>
                      </span>
                      <span className="num font-medium">{formatINR(p.totalPaise)}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="Vendors" className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">Vendors</h2>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditVendor(null);
                    }}
                  >
                    <Icon icon={Plus} size={16} />
                    Add
                  </Button>
                </div>
                <ul>
                  {(vendors.data ?? []).map((v) => (
                    <li key={v.id} className="border-b border-line last:border-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditVendor(v);
                        }}
                        className="w-full py-2.5 text-left active:bg-sunken"
                      >
                        <span className="font-medium">{v.name}</span>
                        {v.phone ? (
                          <span className="block text-sm text-ink-2">{v.phone}</span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </TabsContent>

          <TabsContent value="history">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="text-ink-2">The last 200 changes at {outletName(outlet)}.</p>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={(movements.data ?? []).length === 0}
                  onClick={() => {
                    downloadCsv(
                      `stock-history-${today}.csv`,
                      ['When', 'Material', 'Change', 'Unit', 'What', 'Reason'],
                      (movements.data ?? []).map((m) => [
                        m.createdAt,
                        m.materialName,
                        toBig(m.qty, m.unit),
                        m.unit === 'g' ? 'kg' : m.unit === 'ml' ? 'L' : 'pcs',
                        KIND[m.kind],
                        m.reason,
                      ]),
                    );
                  }}
                >
                  CSV
                </Button>
              </div>
              <Table aria-label="Stock history">
                <THead>
                  <Tr>
                    <Th>When</Th>
                    <Th>Material</Th>
                    <Th>What</Th>
                    <Th numeric>Change</Th>
                  </Tr>
                </THead>
                <TBody>
                  {(movements.data ?? []).map((m) => (
                    <Tr key={m.id}>
                      <Td className="text-sm whitespace-nowrap text-ink-2">{ago(m.createdAt)}</Td>
                      <Td className="font-medium">{m.materialName}</Td>
                      <Td>
                        {KIND[m.kind]}
                        {m.reason ? (
                          <span className="text-sm text-ink-2"> · {m.reason}</span>
                        ) : null}
                      </Td>
                      <Td numeric className={cx(m.qty < 0 ? 'text-danger' : 'text-success')}>
                        {m.qty > 0 ? '+' : ''}
                        {formatQty(m.qty, m.unit)}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          </TabsContent>
        </Tabs>
      </main>

      <StockDialog
        mode={stockMode}
        outlets={outlets.data ?? []}
        outletId={outlet}
        materials={materials.data ?? []}
        vendors={vendors.data ?? []}
        stock={stock.data ?? []}
        today={today}
        onClose={() => {
          setStockMode(undefined);
        }}
        onDone={(message) => {
          setStockMode(undefined);
          toast({ title: message, tone: 'success' });
          refresh();
        }}
      />
      <MaterialDialog
        material={editMaterial}
        orgId={orgId}
        onClose={() => {
          setEditMaterial(undefined);
        }}
        onSaved={() => {
          setEditMaterial(undefined);
          toast({ title: 'Material saved', tone: 'success' });
          refresh();
        }}
      />
      <VendorDialog
        vendor={editVendor}
        orgId={orgId}
        onClose={() => {
          setEditVendor(undefined);
        }}
        onSaved={() => {
          setEditVendor(undefined);
          toast({ title: 'Vendor saved', tone: 'success' });
          refresh();
        }}
      />
      <RecipeDialog
        target={recipeFor}
        orgId={orgId}
        materials={materials.data ?? []}
        lines={recipeFor ? linesFor(recipeFor.target) : []}
        onClose={() => {
          setRecipeFor(undefined);
        }}
        onSaved={() => {
          setRecipeFor(undefined);
          toast({ title: 'Recipe saved', tone: 'success' });
          refresh();
        }}
      />
    </div>
  );
}
