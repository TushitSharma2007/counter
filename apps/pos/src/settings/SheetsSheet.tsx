import {
  fetchOutletSheets,
  fetchSheetsConnected,
  updateSheetsNow,
  type OutletSheets,
} from '@repo/db';
import { Button, cx, Icon, Sheet, SheetContent, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FolderOpen, LayoutDashboard, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function status(o: OutletSheets['outlets'][number]): { text: string; bad: boolean } {
  if (o.lastError) return { text: o.lastError, bad: true };
  if (o.lastSyncedAt)
    return { text: `Updated ${when.format(new Date(o.lastSyncedAt))}`, bad: false };
  return { text: 'Being made. Ready within the hour.', bad: false };
}

/** The café's Google Sheets: a folder in Google Drive with a sheet per outlet, updated hourly. */
export function SheetsSheet({
  orgId,
  open,
  onClose,
}: {
  orgId: string | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const connected = useQuery({
    queryKey: ['sheets-connected'],
    enabled: open,
    staleTime: 10 * 60_000,
    queryFn: () => fetchSheetsConnected(db),
  });
  const sheets = useQuery({
    queryKey: ['outlet-sheets', orgId],
    enabled: open && orgId !== undefined,
    queryFn: () => fetchOutletSheets(db, orgId ?? ''),
  });
  const [busy, setBusy] = useState(false);

  const update = async () => {
    if (!orgId) return;
    setBusy(true);
    try {
      await updateSheetsNow(db, orgId);
      toast({ title: 'Sheets updated', tone: 'success' });
    } catch (e) {
      toast({
        title: 'Sheets not updated',
        description: e instanceof Error ? e.message : '',
        tone: 'danger',
      });
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['outlet-sheets', orgId] });
      setBusy(false);
    }
  };

  const data = sheets.data;
  const off = connected.data === false;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Google Sheets"
        description="A sheet for each outlet: cash opening and closing, sales, items, categories, stock and expenses, and an accounts workbook for the CA. Updated every hour."
        {...(off
          ? {}
          : {
              footer: (
                <Button size="lg" className="w-full" busy={busy} onClick={() => void update()}>
                  <Icon icon={RefreshCw} size={18} />
                  Update now
                </Button>
              ),
            })}
      >
        {sheets.isPending || connected.isPending ? <p className="text-ink-2">Loading…</p> : null}
        {off ? (
          <p className="rounded-md bg-sunken p-3 text-sm text-ink-2">
            Google Sheets isn&rsquo;t switched on yet. Your sheets appear here once it is.
          </p>
        ) : null}
        {data && !off ? (
          <div className="flex flex-col gap-6">
            {data.folderUrl ? (
              <div className="flex flex-col gap-1">
                <a
                  href={data.folderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-12 items-center gap-2 self-start font-semibold underline underline-offset-4"
                >
                  <Icon icon={FolderOpen} size={18} />
                  Open the folder in Google Drive
                </a>
                {data.dashboardUrl ? (
                  <a
                    href={data.dashboardUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-12 items-center gap-2 self-start font-semibold underline underline-offset-4"
                  >
                    <Icon icon={LayoutDashboard} size={18} />
                    Open the owner dashboard (every outlet)
                  </a>
                ) : null}
                {data.sharedWith.length > 0 ? (
                  <p className="text-sm text-ink-2">
                    You can edit it as {data.sharedWith.join(', ')}. Open it signed in to Google
                    with that address.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-ink-2">
                Your folder is being made. It&rsquo;s ready within the hour, and Google emails you a
                link.
              </p>
            )}

            <ul className="rounded-lg border border-line bg-surface" aria-label="Outlet sheets">
              {data.outlets.map((o) => {
                const s = status(o);
                return (
                  <li
                    key={o.outletId}
                    className="flex items-center gap-3 border-b border-line py-2 pr-1 pl-3 last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{o.name}</p>
                      <p className={cx('text-sm', s.bad ? 'text-danger' : 'text-ink-2')}>
                        {s.text}
                      </p>
                    </div>
                    {o.accountsUrl ? (
                      <a
                        href={o.accountsUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${o.name}’s accounts`}
                        className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-semibold active:bg-sunken"
                      >
                        Accounts
                        <Icon icon={ExternalLink} size={16} />
                      </a>
                    ) : null}
                    {o.url ? (
                      <a
                        href={o.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${o.name}’s sheet`}
                        className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-semibold active:bg-sunken"
                      >
                        Open
                        <Icon icon={ExternalLink} size={16} />
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            <p className="text-sm text-ink-2">
              Counter rewrites its own tabs every hour, so changes made in them are lost. Add your
              own tabs for notes and formulas; Counter leaves them alone.
            </p>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
