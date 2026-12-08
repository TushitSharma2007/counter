import { Button, cx, toast } from '@repo/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { since } from '../lib.ts';

/** The café's Google folder and a sheet per outlet, with how each last update went. */
export function CafeSheetsBlock({ cafeId }: { cafeId: string }) {
  const queryClient = useQueryClient();
  const google = useQuery({ queryKey: ['google'], queryFn: api.google });
  const sheets = useQuery({
    queryKey: ['sheets', cafeId],
    queryFn: () => api.sheets(cafeId),
    enabled: Boolean(google.data?.email),
  });
  const update = useMutation({
    mutationFn: () => api.updateSheets(cafeId),
    onSuccess: (r) => {
      toast(
        r.failed > 0
          ? { title: `${String(r.failed)} sheet(s) not updated`, tone: 'danger' }
          : { title: 'Sheets updated', tone: 'success' },
      );
    },
    onError: (e) => {
      toast({ title: 'Sheets not updated', description: e.message, tone: 'danger' });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['sheets', cafeId] });
    },
  });

  return (
    <section aria-label="Google Sheets" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 border-b border-line-strong pb-2">
        <h2 className="font-semibold">Google Sheets</h2>
        {google.data?.email ? (
          <Button
            size="sm"
            variant="secondary"
            busy={update.isPending}
            onClick={() => {
              update.mutate();
            }}
          >
            Make or update now
          </Button>
        ) : null}
      </div>
      {google.data && !google.data.email ? (
        <p className="text-sm text-ink-2">Connect Google on the Cafés page first.</p>
      ) : null}
      {sheets.data ? (
        <>
          {sheets.data.folderUrl ? (
            <p className="text-sm">
              <a
                href={sheets.data.folderUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Open the café’s folder
              </a>
              <span className="text-ink-2">
                {sheets.data.sharedWith.length > 0
                  ? ` · shared with ${sheets.data.sharedWith.join(', ')}`
                  : ' · not shared yet'}
              </span>
            </p>
          ) : (
            <p className="text-sm text-ink-2">No folder yet. It’s made within the hour.</p>
          )}
          <ul className="flex flex-col">
            {sheets.data.outlets.map((o) => (
              <li
                key={o.outletId}
                className="flex flex-col border-b border-line py-1.5 last:border-0"
              >
                <span className="font-medium">{o.name}</span>
                <span className={cx('text-sm', o.lastError ? 'text-danger' : 'text-ink-2')}>
                  {o.lastError ??
                    (o.lastSyncedAt ? `Updated ${since(o.lastSyncedAt)}` : 'Not made yet')}
                  {o.url ? (
                    <>
                      {' · '}
                      <a
                        href={o.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-ink underline"
                      >
                        Open
                      </a>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
