import {
  fetchBillingContext,
  fetchMenu,
  fetchStock,
  fetchStoreDestinations,
  getMe,
  listManagedOutlets,
  listMaterials,
  listMovements,
  listPurchases,
  listRecipeLines,
  listSops,
  listStockOrders,
  listVendors,
  setMaterialActive,
  type Material,
  type MovementKind,
  type StockOrder,
  type Vendor,
} from '@repo/db';
import { businessDate } from '@repo/pos-core';
import {
  Button,
  cx,
  formatINR,
  Icon,
  Input,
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
import { createFileRoute, Link, redirect, useSearch } from '@tanstack/react-router';
import {
  ArrowLeft,
  Lock,
  ArrowRightLeft,
  ClipboardCheck,
  ClipboardList,
  CookingPot,
  PackagePlus,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { CostingTable } from '../inventory/CostingTable.tsx';
import { OrderDialog } from '../inventory/OrderDialog.tsx';
import { OrdersTab } from '../inventory/OrdersTab.tsx';
import { PreparationTab } from '../inventory/PreparationTab.tsx';
import { ProductionDialog } from '../inventory/ProductionDialog.tsx';
import { ProfitTab } from '../inventory/ProfitTab.tsx';
import { RecipeDialog, type RecipeTarget } from '../inventory/RecipeDialog.tsx';
import { MaterialDialog, VendorDialog } from '../inventory/SetupDialogs.tsx';
import { StockDialog, type StockMode } from '../inventory/StockDialog.tsx';
import { StockReportTab } from '../inventory/StockReportTab.tsx';
import { downloadCsv } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { ago } from '../lib/time.ts';
import { costLabel, formatQty, toBig } from '../lib/units.ts';

// Inventory (CLAUDE.md §5 item 7). PC first. Owners set up materials and recipes; owners and
// managers buy, count, waste and move stock at their outlets.
export const Route = createFileRoute('/inventory')({
  // ?outlet= opens on that outlet or the store (Home's Central store row).
  validateSearch: (search: Record<string, unknown>): { outlet?: string } =>
    typeof search.outlet === 'string' ? { outlet: search.outlet } : {},
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: () => <InventoryPage />,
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
  production_in: 'Made',
  production_out: 'Used in a batch',
};
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Owners and managers pick any of their outlets or the store. On the store's own tablet (store)
 * it is the central store only: stock, orders, purchases with their rates, batches, dispatches.
 */
export function InventoryPage({
  store: storeTablet,
  central = false,
  recipesOnly = false,
}: {
  /** The Recipes page: every item and size with its recipe, cost and food cost. */
  recipesOnly?: boolean;
  store?: { staffName: string; onLock: () => void };
  /** The owner's Central store page: the store only, Preparation first. */
  central?: boolean;
} = {}) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['stock-places'],
    queryFn: () => listManagedOutlets(db, { withStore: true }),
  });
  const store = outlets.data?.find((o) => o.isStore);
  // The store's tablet reads no outlet but the store: where it sends comes from the server.
  const destinations = useQuery({
    queryKey: ['store-destinations', store?.id],
    enabled: storeTablet !== undefined && store !== undefined,
    queryFn: () => fetchStoreDestinations(db, store?.id ?? ''),
  });
  const places =
    storeTablet && store
      ? [
          store,
          ...(destinations.data ?? []).map((d) => ({
            id: d.id,
            name: d.name,
            code: d.code,
            orgId: store.orgId,
            isStore: false,
          })),
        ]
      : (outlets.data ?? []);
  const first = storeTablet || central ? store : outlets.data?.[0];
  const orgId = first?.orgId ?? '';
  const isOwner = me.data?.role === 'owner';
  const search: { outlet?: string } = useSearch({ strict: false });
  const [outletId, setOutletId] = useState(search.outlet ?? '');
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
  const sops = useQuery({
    queryKey: ['sops', orgId],
    enabled: orgId !== '',
    queryFn: () => listSops(db, orgId),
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
  const orders = useQuery({
    queryKey: ['stock-orders', orgId, outlet],
    enabled: orgId !== '' && outlet !== '',
    queryFn: () => listStockOrders(db, { orgId, outletId: outlet }),
  });
  const refresh = () => {
    for (const key of [
      'stock-places',
      'stock-orders',
      'stock-needs',
      'materials',
      'vendors',
      'stock',
      'stock-report',
      'recipes',
      'sops',
      'movements',
      'purchases',
      'pnl',
    ])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const [stockMode, setStockMode] = useState<StockMode>();
  const [ordering, setOrdering] = useState(false);
  const [arrived, setArrived] = useState<StockOrder>();
  const [editMaterial, setEditMaterial] = useState<Material | null>();
  const [editVendor, setEditVendor] = useState<Vendor | null>();
  const [recipeFor, setRecipeFor] = useState<RecipeTarget>();
  // true: pick in the dialog; a material id: start on that preparation.
  const [making, setMaking] = useState<boolean | string>(false);
  const madeHere = (materials.data ?? []).filter((m) => m.isActive && m.batchYield !== null);
  const [newPrep, setNewPrep] = useState(false);
  const [find, setFind] = useState('');
  const [category, setCategory] = useState('');
  const atStore = places.find((o) => o.id === outlet)?.isStore === true;

  const here = (stock.data ?? []).filter((s) => s.outletId === outlet);
  const low = here.filter((s) => s.isLow && s.lowStockAt > 0);
  const openOrders = (orders.data ?? []).filter((o) => o.status === 'open').length;
  const value = here.reduce((s, r) => s + Math.max(0, r.valuePaise), 0);
  const lines = recipes.data ?? [];
  const linesFor = (t: RecipeTarget['target']) =>
    lines.filter((l) =>
      'preparedId' in t
        ? l.preparedId === t.preparedId
        : 'modifierId' in t
          ? l.modifierId === t.modifierId
          : l.itemId === t.itemId && l.variantId === t.variantId,
    );
  const sopFor = (t: RecipeTarget['target']) => {
    const found = (sops.data ?? []).find((s) =>
      'preparedId' in t
        ? s.materialId === t.preparedId
        : 'itemId' in t
          ? s.itemId === t.itemId
          : false,
    );
    return found?.steps ?? '';
  };
  const outletName = (id: string) => places.find((o) => o.id === id)?.name ?? '';

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        {storeTablet ? (
          <>
            <span className="ml-2 font-display text-lg font-semibold">
              {store?.name ?? 'Central store'}
            </span>
            <span className="ml-auto text-sm text-canvas/80">{storeTablet.staffName}</span>
            <button
              type="button"
              onClick={storeTablet.onLock}
              className="flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
            >
              <Icon icon={Lock} size={18} />
              Lock
            </button>
          </>
        ) : (
          <>
            <Link
              to="/home"
              className="flex h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
            >
              <Icon icon={ArrowLeft} size={18} />
              My outlets
            </Link>
            <span className="ml-2 font-display text-lg font-semibold">
              {recipesOnly ? 'Recipes' : central ? (store?.name ?? 'Central store') : 'Inventory'}
            </span>
            {central || recipesOnly ? (
              <Link
                to="/inventory"
                className="ml-auto flex h-11 items-center rounded-md px-3 text-sm font-medium active:bg-canvas/10"
              >
                All stock
              </Link>
            ) : null}
          </>
        )}
      </header>

      {recipesOnly ? (
        <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5">
          <div className="flex flex-wrap items-end gap-3">
            <Input
              label="Find an item"
              hideLabel
              placeholder="Find an item, e.g. Latte"
              value={find}
              onChange={(e) => {
                setFind(e.target.value);
              }}
              className="w-72"
            />
            <Select
              label="Category"
              hideLabel
              value={category}
              options={[
                { value: '', label: 'Every category' },
                ...(menu.data?.categories ?? []).map((c) => ({ value: c.id, label: c.name })),
              ]}
              onChange={(e) => {
                setCategory(e.target.value);
              }}
              className="w-56"
            />
            <p className="text-sm text-ink-2">
              {isOwner
                ? 'Press a row to set what it uses and how to make it. Each size can have its own.'
                : 'Only the owner changes recipes.'}
            </p>
          </div>
          <CostingTable
            menu={
              menu.data && {
                ...menu.data,
                items: menu.data.items.filter(
                  (i) =>
                    (category === '' || i.categoryId === category) &&
                    i.name.toLowerCase().includes(find.trim().toLowerCase()),
                ),
              }
            }
            lines={lines}
            materials={materials.data ?? []}
            tax={{
              gstScheme: context.data?.org.gstScheme ?? 'regular',
              pricesIncludeTax: context.data?.org.pricesIncludeTax ?? true,
            }}
            isOwner={isOwner}
            onEdit={setRecipeFor}
          />
        </main>
      ) : (
        <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
          <div className="flex flex-wrap items-end gap-3">
            {storeTablet || central ? null : (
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
            )}
            {/* Not until the outlet is known: a form opened before would have none. */}
            <div className="flex flex-wrap gap-2" hidden={outlet === ''}>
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
                  setOrdering(true);
                }}
              >
                <Icon icon={ClipboardList} size={18} />
                Order stock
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
              {madeHere.length > 0 ? (
                <Button
                  size="md"
                  onClick={() => {
                    setMaking(true);
                  }}
                >
                  <Icon icon={CookingPot} size={18} />
                  Make a batch
                </Button>
              ) : null}
              {places.length > 1 ? (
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

          <Tabs
            key={central || storeTablet ? 'store' : 'outlet'}
            defaultValue={central || storeTablet ? 'prep' : 'stock'}
            className="flex flex-col gap-4"
          >
            <div className="overflow-x-auto">
              <TabsList>
                {atStore ? <TabsTrigger value="prep">Preparation</TabsTrigger> : null}
                <TabsTrigger value="stock">
                  Stock{low.length > 0 ? ` (${String(low.length)} low)` : ''}
                </TabsTrigger>
                <TabsTrigger value="orders">
                  Orders{openOrders > 0 ? ` (${String(openOrders)})` : ''}
                </TabsTrigger>
                <TabsTrigger value="report">Opening &amp; closing</TabsTrigger>
                {storeTablet ? null : (
                  <>
                    <TabsTrigger value="recipes">Recipes &amp; cost</TabsTrigger>
                    <TabsTrigger value="profit">Profit by item</TabsTrigger>
                    <TabsTrigger value="materials">Materials</TabsTrigger>
                  </>
                )}
                <TabsTrigger value="purchases">Purchases</TabsTrigger>
                <TabsTrigger value="history">History</TabsTrigger>
              </TabsList>
            </div>

            {atStore ? (
              <TabsContent value="prep">
                <PreparationTab
                  outletId={outlet}
                  materials={materials.data ?? []}
                  lines={lines}
                  stock={stock.data ?? []}
                  movements={movements.data ?? []}
                  canEdit={isOwner && !storeTablet}
                  onNew={() => {
                    setNewPrep(true);
                  }}
                  onMake={(id) => {
                    setMaking(id);
                  }}
                  onRecipe={(m) => {
                    setRecipeFor({
                      title: m.name,
                      pricePaise: 0,
                      target: { preparedId: m.id },
                      batch: m,
                    });
                  }}
                />
              </TabsContent>
            ) : null}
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
                            Number(b.isLow && b.lowStockAt > 0) -
                            Number(a.isLow && a.lowStockAt > 0),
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

            <TabsContent value="orders">
              <OrdersTab
                orders={orders.data}
                outlet={places.find((o) => o.id === outlet)}
                store={store}
                orgId={orgId}
                isOwner={isOwner}
                myName={storeTablet?.staffName ?? me.data?.name ?? 'Manager'}
                outletName={outletName}
                stock={stock.data ?? []}
                onReceive={(order) => {
                  setArrived(order);
                  setStockMode('purchase');
                }}
                onChanged={refresh}
              />
            </TabsContent>

            <TabsContent value="report">
              <StockReportTab outletId={outlet} outletName={outletName(outlet)} today={today} />
            </TabsContent>

            <TabsContent value="recipes">
              <CostingTable
                menu={menu.data}
                lines={lines}
                materials={materials.data ?? []}
                tax={{
                  gstScheme: context.data?.org.gstScheme ?? 'regular',
                  pricesIncludeTax: context.data?.org.pricesIncludeTax ?? true,
                }}
                isOwner={isOwner}
                onEdit={setRecipeFor}
              />
            </TabsContent>

            <TabsContent value="profit">
              <ProfitTab
                orgId={orgId}
                outletId={outlet}
                outletName={outletName(outlet)}
                today={today}
                canSeeAll={isOwner && (outlets.data?.length ?? 0) > 1}
              />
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
                        <Td>
                          <span className="font-medium">{m.name}</span>
                          {m.batchYield !== null ? (
                            <span className="block text-sm text-ink-2">
                              Made here · {formatQty(m.batchYield, m.unit)} a batch
                              {lines.some((l) => l.preparedId === m.id) ? '' : ' · no batch recipe'}
                            </span>
                          ) : null}
                        </Td>
                        <Td>{m.unit === 'g' ? 'Weight' : m.unit === 'ml' ? 'Volume' : 'Pieces'}</Td>
                        <Td numeric>{costLabel(m.costPaisePerUnit, m.unit)}</Td>
                        <Td numeric>{m.lowStockAt > 0 ? formatQty(m.lowStockAt, m.unit) : '—'}</Td>
                        <Td className="text-right whitespace-nowrap">
                          {isOwner ? (
                            <>
                              {m.batchYield !== null ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setRecipeFor({
                                      title: m.name,
                                      pricePaise: 0,
                                      target: { preparedId: m.id },
                                      batch: m,
                                    });
                                  }}
                                >
                                  Batch recipe
                                </Button>
                              ) : null}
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
      )}

      <StockDialog
        mode={stockMode}
        order={arrived}
        outlets={places}
        outletId={outlet}
        materials={materials.data ?? []}
        vendors={vendors.data ?? []}
        stock={stock.data ?? []}
        today={today}
        onClose={() => {
          setStockMode(undefined);
          setArrived(undefined);
        }}
        onDone={(message) => {
          setStockMode(undefined);
          setArrived(undefined);
          toast({ title: message, tone: 'success' });
          refresh();
        }}
      />
      <OrderDialog
        open={ordering}
        outlet={outlets.data?.find((o) => o.id === outlet)}
        store={store}
        vendors={vendors.data ?? []}
        onClose={() => {
          setOrdering(false);
        }}
        onDone={(message) => {
          setOrdering(false);
          toast({ title: message, tone: 'success' });
          refresh();
        }}
      />
      <ProductionDialog
        open={making !== false}
        startWith={typeof making === 'string' ? making : undefined}
        outletId={outlet}
        outletName={outletName(outlet)}
        materials={materials.data ?? []}
        lines={lines}
        stock={stock.data ?? []}
        onClose={() => {
          setMaking(false);
        }}
        onDone={(message) => {
          setMaking(false);
          toast({ title: message, tone: 'success' });
          refresh();
        }}
      />
      <MaterialDialog
        material={newPrep ? null : editMaterial}
        made={newPrep}
        orgId={orgId}
        onClose={() => {
          setEditMaterial(undefined);
          setNewPrep(false);
        }}
        onSaved={() => {
          setEditMaterial(undefined);
          toast({
            title: newPrep
              ? 'Saved. Now press Recipe & steps to add what it uses.'
              : 'Material saved',
            tone: 'success',
          });
          setNewPrep(false);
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
        sop={recipeFor ? sopFor(recipeFor.target) : ''}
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
