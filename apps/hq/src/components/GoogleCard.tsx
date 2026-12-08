import { Button, toast } from '@repo/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../api.ts';

/** Your Google account, where every café's folder and outlet sheets are made. */
export function GoogleCard() {
  const queryClient = useQueryClient();
  const google = useQuery({ queryKey: ['google'], queryFn: api.google });

  // Back from Google's consent page.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('google');
    if (!result) return;
    toast(
      result === 'connected'
        ? { title: 'Google connected. Sheets are made within the hour.', tone: 'success' }
        : { title: 'Google wasn’t connected', description: 'Try again.', tone: 'danger' },
    );
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  }, []);

  const connect = useMutation({
    mutationFn: api.connectGoogle,
    onSuccess: ({ url }) => {
      window.location.assign(url);
    },
    onError: (e) => {
      toast({ title: 'Couldn’t start', description: e.message, tone: 'danger' });
    },
  });
  const disconnect = useMutation({
    mutationFn: api.disconnectGoogle,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['google'] });
      toast({ title: 'Google disconnected. Sheets stop updating.' });
    },
    onError: (e) => {
      toast({ title: 'Couldn’t disconnect', description: e.message, tone: 'danger' });
    },
  });

  if (!google.data) return null;
  const { configured, email } = google.data;
  return (
    <section
      aria-label="Google Sheets"
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-line py-3"
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Google Sheets</p>
        <p className="text-sm text-ink-2">
          {email
            ? `Connected as ${email}. Every café gets a folder in this Drive, with a sheet per outlet, shared with its owner.`
            : configured
              ? 'Connect your Google account and Counter makes a sheet for every outlet in your Drive.'
              : 'To switch it on, add HQ_GOOGLE_CLIENT_ID and HQ_GOOGLE_CLIENT_SECRET to apps/hq/.env.local and restart HQ.'}
        </p>
      </div>
      {email ? (
        <Button
          size="sm"
          variant="ghost"
          busy={disconnect.isPending}
          onClick={() => {
            if (window.confirm('Disconnect Google? Sheets stop updating until you connect again.'))
              disconnect.mutate();
          }}
        >
          Disconnect
        </Button>
      ) : configured ? (
        <Button
          size="sm"
          variant="primary"
          busy={connect.isPending}
          onClick={() => {
            connect.mutate();
          }}
        >
          Connect Google
        </Button>
      ) : null}
    </section>
  );
}
