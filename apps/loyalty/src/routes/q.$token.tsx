import { createFileRoute } from '@tanstack/react-router';
import { TapFlow } from '../tap/TapFlow.tsx';

// A scanned stamp QR (LOYALTY_SPEC §5.2): /q/<code>, from the counter screen that makes a new
// code every 30 seconds. Checked on the server; each code works once per customer.
export const Route = createFileRoute('/q/$token')({ component: ScanPage });

function ScanPage() {
  const { token } = Route.useParams();
  return <TapFlow request={{ q: token }} memo={token} />;
}
