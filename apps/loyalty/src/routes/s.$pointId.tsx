import { createFileRoute } from '@tanstack/react-router';
import { TapFlow } from '../tap/TapFlow.tsx';

// An NFC tap (LOYALTY_SPEC §5.1): /s/<stampPointId>?t=<token>&m=<UID>x<counter>.
interface Search {
  t?: string;
  m?: string;
}

export const Route = createFileRoute('/s/$pointId')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s.t === 'string' ? { t: s.t } : {}),
    ...(typeof s.m === 'string' ? { m: s.m } : {}),
  }),
  component: TapPage,
});

function TapPage() {
  const { t = '', m = '' } = Route.useSearch();
  return <TapFlow request={{ token: t, m }} memo={m} />;
}
