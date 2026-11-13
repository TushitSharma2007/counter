import { Button, Icon, StatusPill, Toaster } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from './api.ts';
import { href, useRoute } from './route.ts';
import { CafeList } from './screens/CafeList.tsx';
import { CafePage } from './screens/CafePage.tsx';
import { NewCafe } from './screens/NewCafe.tsx';

export function App() {
  const route = useRoute();
  const info = useQuery({ queryKey: ['info'], queryFn: api.info, staleTime: Infinity });

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-10 bg-ink text-canvas">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4">
          <a href={href({ name: 'list' })} className="font-display text-lg font-semibold">
            Counter HQ
          </a>
          {info.data ? (
            <StatusPill
              tone={info.data.label.startsWith('Live') ? 'warning' : 'neutral'}
              className="!h-6"
            >
              {info.data.label}
            </StatusPill>
          ) : null}
          <div className="ml-auto">
            {route.name !== 'new' ? (
              <Button variant="accent" size="sm" asChild>
                <a href={href({ name: 'new' })}>
                  <Icon icon={Plus} size={16} />
                  New café
                </a>
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      {info.isError ? (
        <p className="bg-danger-soft px-4 py-2 text-center text-danger">{info.error.message}</p>
      ) : null}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {route.name === 'list' ? <CafeList /> : null}
        {route.name === 'new' ? <NewCafe /> : null}
        {route.name === 'cafe' ? <CafePage id={route.id} /> : null}
      </main>
      <Toaster />
    </div>
  );
}
