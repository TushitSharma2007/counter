import {
  bulkUpdateItems,
  fetchMenu,
  getMe,
  isSignedIn,
  listManagedOutlets,
  type Menu,
  type MenuItem,
  setOutletOverride,
} from '@repo/db';
import {
  Button,
  cx,
  FoodMark,
  formatINR,
  Icon,
  Input,
  PriceTag,
  Segmented,
  Select,
  StatusPill,
  Switch,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import {
  ArrowLeft,
  FileSpreadsheet,
  Layers,
  ListTree,
  Percent,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { AddOnsSheet } from '../menu/AddOnsSheet.tsx';
import { CategoriesSheet } from '../menu/CategoriesSheet.tsx';
import { DiscountsSheet } from '../menu/DiscountsSheet.tsx';
import { ItemEditor } from '../menu/ItemEditor.tsx';
import { BulkDialog, type BulkKind } from '../menu/BulkDialog.tsx';
import { downloadXlsx } from '../lib/xlsx.ts';
import { db } from '../lib/db.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { loadDevice } from '../lib/device.ts';

// Menu management (CLAUDE.md §5 item 2). Owners change items and prices; managers mark items sold
// out at their own outlets. PC-first and dense, still usable on a phone.
export const Route = createFileRoute('/menu')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    if (!(await isSignedIn(db))) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: MenuPage,
});

function priceLine(item: MenuItem) {
  if (item.variants.length === 0) return formatINR(item.pricePaise);
  return item.variants.map((v) => `${v.name.charAt(0)} ${formatINR(v.pricePaise)}`).join(' · ');
}

function differsFromMenu(item: MenuItem): boolean {
  return (
    item.pricePaise !== item.basePricePaise ||
    item.variants.some((v) => v.pricePaise !== v.basePricePaise)
  );
}

function MenuPage() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const isOwner = me.data?.role === 'owner';

  const [outletId, setOutletId] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<MenuItem | 'new'>();
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [addOnsOpen, setAddOnsOpen] = useState(false);
  const [discountsOpen, setDiscountsOpen] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<'all' | 'on' | 'off' | 'soldout'>('all');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [bulk, setBulk] = useState<BulkKind>();
  const [working, setWorking] = useState(false);

  // Managers always look at one of their outlets; owners can also see plain menu prices.
  const viewOutlet = outletId || (isOwner ? '' : (outlets.data?.[0]?.id ?? ''));
  const orgId = outlets.data?.[0]?.orgId;

  const menu = useQuery({
    queryKey: ['menu-admin', orgId, viewOutlet],
    enabled: orgId !== undefined,
    queryFn: () =>
      fetchMenu(db, {
        orgId: orgId ?? '',
        includeInactive: true,
        ...(viewOutlet ? { outletId: viewOutlet } : {}),
      }),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['menu-admin'] });
    void queryClient.invalidateQueries({ queryKey: ['menu'] });
    void queryClient.invalidateQueries({ queryKey: ['item-overrides'] });
  };

  const setAvailable = async (m: Menu, item: MenuItem, available: boolean) => {
    try {
      await setOutletOverride(db, {
        orgId: m.orgId,
        outletId: viewOutlet,
        itemId: item.id,
        pricePaise: item.pricePaise !== item.basePricePaise ? item.pricePaise : null,
        isAvailable: available,
      });
      refresh();
    } catch {
      toast({
        title: 'Couldn’t update',
        description: 'Check your connection and try again.',
        tone: 'danger',
      });
    }
  };

  const data = menu.data;
  const outletName = outlets.data?.find((o) => o.id === viewOutlet)?.name;
  const q = search.trim().toLowerCase();
  const matches = (item: MenuItem) =>
    (!q || item.name.toLowerCase().includes(q) || item.code.toLowerCase().startsWith(q)) &&
    (status === 'all' ||
      (status === 'on' && item.isActive) ||
      (status === 'off' && !item.isActive) ||
      (status === 'soldout' && viewOutlet !== '' && !item.available));
  const shown = data
    ? data.items.filter((i) => matches(i) && (!categoryId || i.categoryId === categoryId))
    : [];
  const pickedItems = data ? data.items.filter((i) => picked.has(i.id)) : [];
  const togglePick = (ids: string[], on: boolean) => {
    setPicked((now) => {
      const next = new Set(now);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const allShownPicked = shown.length > 0 && shown.every((i) => picked.has(i.id));

  const switchOnMenu = async (on: boolean) => {
    if (!data) return;
    setWorking(true);
    try {
      const n = await bulkUpdateItems(db, data.orgId, [...picked], { isActive: on });
      toast({
        title: `${String(n)} ${n === 1 ? 'item' : 'items'} ${on ? 'back on the menu' : 'off the menu'}`,
        tone: 'success',
      });
      setPicked(new Set());
      refresh();
    } catch (e) {
      toast({
        title: 'Couldn’t change them',
        description: e instanceof Error ? e.message : 'Check your connection and try again.',
        tone: 'danger',
      });
    } finally {
      setWorking(false);
    }
  };

  const markAvailable = async (on: boolean) => {
    if (!data || !viewOutlet) return;
    setWorking(true);
    try {
      for (const item of pickedItems) {
        await setOutletOverride(db, {
          orgId: data.orgId,
          outletId: viewOutlet,
          itemId: item.id,
          pricePaise: item.pricePaise !== item.basePricePaise ? item.pricePaise : null,
          isAvailable: on,
        });
      }
      toast({
        title: `${String(pickedItems.length)} ${pickedItems.length === 1 ? 'item' : 'items'} ${on ? 'back in stock' : 'sold out'} at ${outletName ?? 'this outlet'}`,
        tone: 'success',
      });
      setPicked(new Set());
      refresh();
    } catch {
      toast({
        title: 'Couldn’t update',
        description: 'Check your connection and try again.',
        tone: 'danger',
      });
    } finally {
      setWorking(false);
    }
  };

  const exportExcel = () => {
    if (!data) return;
    const cat = (id: string) => data.categories.find((c) => c.id === id)?.name ?? '';
    downloadXlsx('menu.xlsx', [
      {
        name: 'Menu',
        title: [outletName ? `Menu at ${outletName}` : 'Menu prices'],
        header: [
          'Category',
          'Item',
          'Code',
          'Food',
          'Size',
          'Price (₹)',
          'GST %',
          'On the menu',
          ...(outletName ? ['Available'] : []),
        ],
        rows: data.items.flatMap((i) =>
          (i.variants.length > 0
            ? i.variants
            : [{ id: i.id, name: '', pricePaise: i.pricePaise }]
          ).map((v) => [
            cat(i.categoryId),
            i.name,
            i.code,
            i.food === 'veg' ? 'Veg' : i.food === 'egg' ? 'Egg' : 'Non-veg',
            v.name,
            v.pricePaise / 100,
            i.taxRateBp / 100,
            i.isActive ? 'Yes' : 'No',
            ...(outletName ? [i.available ? 'Yes' : 'Sold out'] : []),
          ]),
        ),
      },
    ]);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          className="flex h-11 lg:hidden items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          My outlets
        </Link>
        <span className="ml-2 font-display text-lg font-semibold">Menu</span>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Menu items</h1>
            <p className="num text-ink-2">
              {menu.data
                ? `${menu.data.items.length} items · ${menu.data.categories.length} categories`
                : ' '}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isOwner ? (
              <>
                <Button
                  onClick={() => {
                    setCategoriesOpen(true);
                  }}
                >
                  <Icon icon={ListTree} size={18} />
                  Categories
                </Button>
                <Button
                  onClick={() => {
                    setAddOnsOpen(true);
                  }}
                >
                  <Icon icon={Layers} size={18} />
                  Add-ons
                </Button>
                <Button
                  onClick={() => {
                    setDiscountsOpen(true);
                  }}
                >
                  <Icon icon={Percent} size={18} />
                  Discounts
                </Button>
              </>
            ) : null}
            <Button onClick={exportExcel} disabled={!data}>
              <Icon icon={FileSpreadsheet} size={18} />
              Excel
            </Button>
            {isOwner ? (
              <Button
                variant="accent"
                onClick={() => {
                  setEditing('new');
                }}
              >
                <Icon icon={Plus} size={18} />
                Add item
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_16rem_auto]">
          <Input
            label="Find an item"
            hideLabel
            placeholder="Find by name or code"
            prefix={<Icon icon={Search} size={18} />}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
          <Select
            label="Prices and availability at"
            hideLabel
            value={viewOutlet}
            options={[
              ...(isOwner ? [{ value: '', label: 'Menu prices (all outlets)' }] : []),
              ...(outlets.data ?? []).map((o) => ({ value: o.id, label: `At ${o.name}` })),
            ]}
            onChange={(e) => {
              setOutletId(e.target.value);
              if (e.target.value === '' && status === 'soldout') setStatus('all');
            }}
          />
          <div className="overflow-x-auto md:col-span-2 xl:col-span-1">
            <Segmented
              label="Show"
              value={status}
              options={[
                { value: 'all', label: 'All' },
                { value: 'on', label: 'On the menu' },
                { value: 'off', label: 'Off' },
                ...(viewOutlet ? [{ value: 'soldout' as const, label: 'Sold out' }] : []),
              ]}
              onChange={setStatus}
              className="min-w-[22rem]"
            />
          </div>
        </div>

        {menu.isPending ? <p className="text-ink-2">Loading the menu…</p> : null}
        {menu.data?.items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line-strong p-8 text-center">
            <p className="text-md font-semibold">No items yet</p>
            <p className="text-ink-2">Add your first drink, like Cold Coffee at ₹149.</p>
          </div>
        ) : null}

        {data && data.items.length > 0 ? (
          <div className="grid gap-5 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start">
            <nav
              aria-label="Categories"
              className="hidden overflow-hidden rounded-lg border border-line bg-surface lg:sticky lg:top-4 lg:block"
            >
              {[{ id: '', name: 'All items', isActive: true }, ...data.categories].map((c) => {
                const count = data.items.filter(
                  (i) => matches(i) && (c.id === '' || i.categoryId === c.id),
                ).length;
                return (
                  <button
                    key={c.id || 'all'}
                    type="button"
                    aria-pressed={categoryId === c.id}
                    onClick={() => {
                      setCategoryId(c.id);
                    }}
                    className={cx(
                      'flex h-11 w-full items-center justify-between gap-2 border-b border-line px-3 text-left text-sm last:border-0 active:bg-sunken',
                      categoryId === c.id ? 'bg-accent-soft font-semibold text-ink' : 'text-ink-2',
                      !c.isActive && 'italic',
                    )}
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="num shrink-0 text-xs">{count}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex min-w-0 flex-col gap-5">
              <div className="lg:hidden">
                <Select
                  label="Category"
                  hideLabel
                  value={categoryId}
                  options={[
                    { value: '', label: 'All categories' },
                    ...data.categories.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                  }}
                />
              </div>

              <div
                role="toolbar"
                aria-label="Actions"
                className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2"
              >
                <label className="flex h-11 items-center gap-2 pr-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={allShownPicked}
                    onChange={() => {
                      togglePick(
                        shown.map((i) => i.id),
                        !allShownPicked,
                      );
                    }}
                    className="size-5 accent-(--accent)"
                  />
                  {picked.size > 0 ? `${String(picked.size)} picked` : 'Pick all'}
                </label>
                {picked.size > 0 ? (
                  <button
                    type="button"
                    aria-label="Clear picked items"
                    onClick={() => {
                      setPicked(new Set());
                    }}
                    className="grid size-11 place-items-center rounded-md text-ink-2 active:bg-sunken"
                  >
                    <Icon icon={X} size={18} />
                  </button>
                ) : null}
                {picked.size === 0 ? (
                  <span className="text-sm text-ink-2">Tick items to change many at once.</span>
                ) : (
                  <>
                    {viewOutlet ? (
                      <>
                        <Button
                          size="sm"
                          disabled={working}
                          onClick={() => void markAvailable(false)}
                        >
                          Sold out at {outletName}
                        </Button>
                        <Button
                          size="sm"
                          disabled={working}
                          onClick={() => void markAvailable(true)}
                        >
                          Back in stock
                        </Button>
                      </>
                    ) : null}
                    {isOwner ? (
                      <>
                        <Button
                          size="sm"
                          disabled={working}
                          onClick={() => void switchOnMenu(false)}
                        >
                          Off the menu
                        </Button>
                        <Button
                          size="sm"
                          disabled={working}
                          onClick={() => void switchOnMenu(true)}
                        >
                          On the menu
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setBulk('price');
                          }}
                        >
                          Change prices
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setBulk('category');
                          }}
                        >
                          Move
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setBulk('gst');
                          }}
                        >
                          GST
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setBulk('food');
                          }}
                        >
                          Food mark
                        </Button>
                      </>
                    ) : null}
                  </>
                )}
              </div>

              {data.categories
                .filter((c) => !categoryId || c.id === categoryId)
                .map((category) => {
                  const items = shown.filter((i) => i.categoryId === category.id);
                  if (items.length === 0 && (q || status !== 'all')) return null;
                  return (
                    <section key={category.id} aria-label={category.name}>
                      <div className="flex items-center gap-2 border-b border-line-strong pb-2">
                        <h2 className="text-md font-semibold">{category.name}</h2>
                        <span className="num text-sm text-ink-2">{items.length}</span>
                        {!category.isActive ? (
                          <StatusPill tone="neutral" className="!h-6">
                            Off the menu
                          </StatusPill>
                        ) : null}
                      </div>

                      <div className="hidden grid-cols-[2.75rem_minmax(0,1fr)_9rem_3.5rem_8rem_9.5rem_4.5rem] gap-3 border-b border-line py-2 text-xs font-medium tracking-wide text-ink-2 uppercase md:grid">
                        <span />
                        <span>Item</span>
                        <span className="text-right">
                          {outletName ? `Price at ${outletName}` : 'Price'}
                        </span>
                        <span className="text-right">GST</span>
                        <span>Add-ons</span>
                        <span>{outletName ? 'Available' : ''}</span>
                        <span />
                      </div>

                      <ul>
                        {items.length === 0 ? (
                          <li className="py-4 text-ink-2">No items in this category.</li>
                        ) : null}
                        {items.map((item) => (
                          <li
                            key={item.id}
                            className={cx(
                              'grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line py-2',
                              'md:grid-cols-[2.75rem_minmax(0,1fr)_9rem_3.5rem_8rem_9.5rem_4.5rem]',
                              picked.has(item.id) && 'bg-accent-soft',
                              !item.isActive && 'opacity-60',
                            )}
                          >
                            <label className="grid size-11 place-items-center">
                              <input
                                type="checkbox"
                                aria-label={`Pick ${item.name}`}
                                checked={picked.has(item.id)}
                                onChange={(e) => {
                                  togglePick([item.id], e.target.checked);
                                }}
                                className="size-5 accent-(--accent)"
                              />
                            </label>
                            <div className="flex min-w-0 items-center gap-2.5">
                              <FoodMark type={item.food} size={13} />
                              <span className="truncate font-semibold">{item.name}</span>
                              <span className="text-xs font-medium tracking-wide text-ink-2">
                                {item.code}
                              </span>
                              {!item.isActive ? (
                                <StatusPill tone="neutral" className="!h-6">
                                  Off
                                </StatusPill>
                              ) : null}
                            </div>
                            <div className="num text-right text-sm md:text-base">
                              {item.variants.length === 0 ? (
                                <PriceTag paise={item.pricePaise} />
                              ) : (
                                priceLine(item)
                              )}
                              {viewOutlet && differsFromMenu(item) ? (
                                <span className="block text-xs text-ink-2">outlet price</span>
                              ) : null}
                            </div>
                            <span className="num hidden text-right text-ink-2 md:block">
                              {item.taxRateBp / 100}%
                            </span>
                            <span className="hidden truncate text-sm text-ink-2 md:block">
                              {item.modifierGroupIds
                                .map((id) => data.modifierGroups[id]?.name)
                                .filter(Boolean)
                                .join(', ') || '—'}
                            </span>
                            <div className="col-span-3 flex items-center justify-between gap-2 pl-14 md:col-span-2 md:contents">
                              {viewOutlet ? (
                                <Switch
                                  checked={item.available}
                                  label={`${item.name} available at ${outletName ?? 'this outlet'}`}
                                  text={item.available ? 'Available' : 'Sold out'}
                                  onChange={(on) => void setAvailable(data, item, on)}
                                />
                              ) : (
                                <span className="hidden md:block" />
                              )}
                              {isOwner ? (
                                <Button
                                  size="sm"
                                  className="h-11 md:justify-self-end"
                                  onClick={() => {
                                    setEditing(item);
                                  }}
                                >
                                  Edit
                                </Button>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              {shown.length === 0 ? (
                <p className="text-ink-2">
                  {q ? `No item matches “${search.trim()}”.` : 'No items to show here.'}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </main>

      {menu.data ? (
        <>
          <ItemEditor
            open={editing !== undefined}
            item={editing === 'new' ? undefined : editing}
            menu={menu.data}
            outlets={outlets.data ?? []}
            onClose={() => {
              setEditing(undefined);
            }}
            onSaved={() => {
              setEditing(undefined);
              refresh();
            }}
          />
          <CategoriesSheet
            open={categoriesOpen}
            menu={menu.data}
            onClose={() => {
              setCategoriesOpen(false);
            }}
            onChanged={refresh}
          />
          <DiscountsSheet
            open={discountsOpen}
            orgId={menu.data.orgId}
            onClose={() => {
              setDiscountsOpen(false);
            }}
          />
          <BulkDialog
            kind={bulk}
            menu={menu.data}
            items={pickedItems}
            onClose={() => {
              setBulk(undefined);
            }}
            onDone={() => {
              setBulk(undefined);
              setPicked(new Set());
              refresh();
            }}
          />
          <AddOnsSheet
            open={addOnsOpen}
            menu={menu.data}
            onClose={() => {
              setAddOnsOpen(false);
            }}
            onChanged={refresh}
          />
        </>
      ) : null}
    </div>
  );
}
