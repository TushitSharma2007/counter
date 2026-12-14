import type { HazriShops } from '@repo/db/hq';
import { Button, Input, toast } from '@repo/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';

/**
 * The café's Hazri link: paste the key the owner made in Hazri (Settings, Connect to Counter),
 * then say which Hazri shop each outlet is. Each outlet's sheet then gets an Attendance tab.
 */
export function CafeHazriBlock({ cafeId }: { cafeId: string }) {
  const queryClient = useQueryClient();
  const link = useQuery({ queryKey: ['hazri', cafeId], queryFn: () => api.hazri(cafeId) });
  const [key, setKey] = useState('');
  const [found, setFound] = useState<HazriShops>();
  const [picks, setPicks] = useState<Record<string, string>>({});

  const check = useMutation({
    mutationFn: () => api.hazriShops(cafeId, key.trim() || undefined),
    onSuccess: (got) => {
      setFound(got);
      const start: Record<string, string> = {};
      for (const o of link.data?.outlets ?? []) {
        const same =
          (o.shopId && got.shops.find((s) => s.id === o.shopId)) ??
          got.shops.find((s) => s.name.trim().toLowerCase() === o.name.trim().toLowerCase());
        if (same) start[o.outletId] = same.id;
      }
      setPicks(start);
    },
    onError: (e) => {
      toast({ title: 'Hazri not read', description: e.message, tone: 'danger' });
    },
  });
  const save = useMutation({
    mutationFn: () => {
      if (!found) throw new Error('Check the key first.');
      return api.saveHazri(cafeId, {
        ...(key.trim() ? { key: key.trim(), hazriName: found.hazriName } : {}),
        outlets: Object.entries(picks).flatMap(([outletId, shopId]) => {
          const shop = found.shops.find((s) => s.id === shopId);
          return shop ? [{ outletId, shopId, shopName: shop.name }] : [];
        }),
      });
    },
    onSuccess: () => {
      toast({
        title: 'Hazri linked. Attendance goes in the sheets at the next update.',
        tone: 'success',
      });
      setFound(undefined);
      setKey('');
      void queryClient.invalidateQueries({ queryKey: ['hazri', cafeId] });
    },
    onError: (e) => {
      toast({ title: 'Not saved', description: e.message, tone: 'danger' });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.removeHazri(cafeId),
    onSuccess: () => {
      toast({ title: 'Hazri unlinked', tone: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['hazri', cafeId] });
    },
  });

  return (
    <section aria-label="Hazri attendance" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 border-b border-line-strong pb-2">
        <h2 className="font-semibold">Hazri attendance</h2>
        {link.data?.linked && !found ? (
          <Button
            size="sm"
            variant="secondary"
            busy={check.isPending}
            onClick={() => {
              check.mutate();
            }}
          >
            Change shops
          </Button>
        ) : null}
      </div>

      {link.data?.linked && !found ? (
        <>
          <p className="text-sm text-ink-2">
            Linked to {link.data.hazriName}. Each outlet&rsquo;s sheet has an Attendance tab.
          </p>
          <ul className="flex flex-col">
            {link.data.outlets.map((o) => (
              <li
                key={o.outletId}
                className="flex justify-between border-b border-line py-1.5 text-sm last:border-0"
              >
                <span className="font-medium">{o.name}</span>
                <span className="text-ink-2">{o.shopName ?? 'No Hazri shop'}</span>
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            variant="ghost"
            busy={remove.isPending}
            onClick={() => {
              if (confirm('Unlink Hazri? The Attendance tabs stop updating.')) remove.mutate();
            }}
          >
            Unlink
          </Button>
        </>
      ) : null}

      {!link.data?.linked || found ? (
        <>
          {!found ? (
            <>
              <p className="text-sm text-ink-2">
                The owner makes a key in Hazri: Settings, Connect to Counter. Paste it here.
              </p>
              <Input
                label="Hazri key"
                placeholder="hzk_…"
                value={key}
                autoComplete="off"
                onChange={(e) => {
                  setKey(e.target.value);
                }}
              />
              <Button
                size="sm"
                variant="secondary"
                busy={check.isPending}
                disabled={!key.trim()}
                onClick={() => {
                  check.mutate();
                }}
              >
                Check key
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm">
                Hazri business: <span className="font-medium">{found.hazriName}</span>. Which shop
                is each outlet?
              </p>
              {(link.data?.outlets ?? []).map((o) => (
                <label key={o.outletId} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">{o.name}</span>
                  <select
                    className="h-10 rounded-md border border-line bg-surface px-2"
                    value={picks[o.outletId] ?? ''}
                    onChange={(e) => {
                      setPicks((p) => ({ ...p, [o.outletId]: e.target.value }));
                    }}
                  >
                    <option value="">Not in Hazri</option>
                    {found.shops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  busy={save.isPending}
                  onClick={() => {
                    save.mutate();
                  }}
                >
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFound(undefined);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </>
          )}
        </>
      ) : null}
    </section>
  );
}
