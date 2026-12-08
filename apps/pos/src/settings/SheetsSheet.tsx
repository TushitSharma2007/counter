import {
  fetchSheetLink,
  fetchSheetsAccount,
  removeSheetLink,
  saveSheetLink,
  syncSheetNow,
  type SheetLink,
} from '@repo/db';
import { Button, cx, Icon, Input, Sheet, SheetContent, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function status(link: SheetLink): { text: string; bad: boolean } {
  if (link.lastError) return { text: link.lastError, bad: true };
  if (link.lastSyncedAt) {
    return { text: `Updated ${when.format(new Date(link.lastSyncedAt))}`, bad: false };
  }
  return { text: 'First update within the hour, or tap Update now', bad: false };
}

/** The owner's Google Sheet: Counter rewrites its sales, day close, stock and expenses tabs. */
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
  const link = useQuery({
    queryKey: ['sheet-link', orgId],
    enabled: open && orgId !== undefined,
    queryFn: () => fetchSheetLink(db, orgId ?? ''),
  });
  const account = useQuery({
    queryKey: ['sheets-account'],
    enabled: open,
    staleTime: 10 * 60_000,
    queryFn: () => fetchSheetsAccount(db),
  });
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState<string>();
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<'save' | 'sync' | 'remove'>();

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['sheet-link', orgId] });
  };

  const save = async () => {
    if (!orgId) return;
    setBusy('save');
    setPasteError(undefined);
    try {
      await saveSheetLink(db, orgId, pasted);
      setPasted('');
      setChanging(false);
      refresh();
      toast({ title: 'Sheet linked', tone: 'success' });
    } catch (e) {
      setPasteError(e instanceof Error ? e.message : 'Couldn’t save it');
    } finally {
      setBusy(undefined);
    }
  };

  const sync = async () => {
    if (!orgId) return;
    setBusy('sync');
    try {
      await syncSheetNow(db, orgId);
      toast({ title: 'Sheet updated', tone: 'success' });
    } catch (e) {
      toast({
        title: 'Sheet not updated',
        description: e instanceof Error ? e.message : '',
        tone: 'danger',
      });
    } finally {
      refresh();
      setBusy(undefined);
    }
  };

  const remove = async () => {
    if (!orgId) return;
    setBusy('remove');
    try {
      await removeSheetLink(db, orgId);
      refresh();
      toast({ title: 'Sheet unlinked. Counter won’t change it any more.' });
    } catch {
      toast({ title: 'Couldn’t unlink it', tone: 'danger' });
    } finally {
      setBusy(undefined);
    }
  };

  const email = account.data ?? null;
  const copy = () => {
    if (!email) return;
    navigator.clipboard
      .writeText(email)
      .then(() => {
        toast({ title: 'Email copied' });
      })
      .catch(() => {
        toast({ title: 'Couldn’t copy. Select it and copy instead.', tone: 'danger' });
      });
  };

  const current = link.data ?? null;
  const showForm = current === null || changing;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setChanging(false);
          setPasteError(undefined);
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        title="Google Sheet"
        description="Sales by day and item, day close, stock and expenses, updated every hour."
        {...(current && !changing
          ? {
              footer: (
                <Button
                  size="lg"
                  className="w-full"
                  busy={busy === 'sync'}
                  disabled={!email}
                  onClick={() => void sync()}
                >
                  <Icon icon={RefreshCw} size={18} />
                  Update now
                </Button>
              ),
            }
          : {})}
      >
        {link.isPending ? <p className="text-ink-2">Loading…</p> : null}
        {account.isSuccess && !email ? (
          <p className="mb-5 rounded-md bg-sunken p-3 text-sm text-ink-2">
            Google Sheets isn&rsquo;t switched on yet. You can link a sheet now; it starts filling
            once it is.
          </p>
        ) : null}

        {link.isSuccess && current && !changing ? (
          <div className="flex flex-col gap-6">
            <div className="rounded-lg border border-line bg-surface p-4">
              <a
                href={current.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-12 items-center gap-2 font-semibold underline underline-offset-4"
              >
                Open the sheet
                <Icon icon={ExternalLink} size={16} />
              </a>
              <p
                className={cx('text-sm', status(current).bad ? 'text-danger' : 'text-ink-2')}
                role="status"
              >
                {status(current).text}
              </p>
            </div>
            <div className="text-sm text-ink-2">
              <p>
                Counter rewrites the tabs <b>Daily</b>, <b>Items</b>, <b>Day close</b>, <b>Stock</b>{' '}
                and <b>Expenses</b> with last month and this month so far. Make your own tabs for
                notes and formulas; Counter leaves them alone.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line pt-5">
              <Button
                variant="secondary"
                onClick={() => {
                  setChanging(true);
                }}
              >
                Use another sheet
              </Button>
              <Button variant="ghost" busy={busy === 'remove'} onClick={() => void remove()}>
                Stop updating
              </Button>
            </div>
          </div>
        ) : null}

        {link.isSuccess && showForm ? (
          <ol className="flex flex-col gap-5">
            <li className="flex flex-col gap-2">
              <p className="font-semibold">1. Make a Google Sheet</p>
              <a
                href="https://sheets.new"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-12 items-center gap-2 self-start text-sm font-semibold underline underline-offset-4"
              >
                Make a new sheet
                <Icon icon={ExternalLink} size={16} />
              </a>
            </li>
            <li className="flex flex-col gap-2">
              <p className="font-semibold">2. Share it with Counter as an Editor</p>
              {email ? (
                <div className="flex items-center gap-2 rounded-md bg-sunken py-1 pr-1 pl-3">
                  <code className="min-w-0 flex-1 truncate text-sm select-all">{email}</code>
                  <button
                    type="button"
                    aria-label="Copy the email"
                    onClick={copy}
                    className="grid size-12 shrink-0 place-items-center rounded-md text-ink-2 active:bg-surface"
                  >
                    <Icon icon={Copy} size={18} />
                  </button>
                </div>
              ) : (
                <p className="text-sm text-ink-2">The address appears here once it&rsquo;s on.</p>
              )}
              <p className="text-sm text-ink-2">
                In the sheet, tap Share, paste this address, choose Editor and send.
              </p>
            </li>
            <li>
              <form
                noValidate
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save();
                }}
              >
                <p className="font-semibold">3. Paste the sheet&rsquo;s link</p>
                <Input
                  label="Sheet link"
                  hideLabel
                  inputMode="url"
                  placeholder="https://docs.google.com/spreadsheets/d/…"
                  value={pasted}
                  onChange={(e) => {
                    setPasted(e.target.value);
                    setPasteError(undefined);
                  }}
                  {...(pasteError ? { error: pasteError } : {})}
                />
                <div className="flex gap-2">
                  <Button type="submit" busy={busy === 'save'} disabled={pasted.trim() === ''}>
                    Link this sheet
                  </Button>
                  {changing ? (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setChanging(false);
                      }}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </form>
            </li>
          </ol>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
