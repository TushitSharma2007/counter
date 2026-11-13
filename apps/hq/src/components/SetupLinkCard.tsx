import type { SetupLink } from '@repo/db/hq';
import { Button, Icon, toast } from '@repo/ui';
import { Copy, MessageCircle } from 'lucide-react';
import { whatsAppSetup } from '../lib.ts';

/** The owner's one-time sign-in link: copy it, or send it on WhatsApp. */
export function SetupLinkCard({
  setup,
  ownerName,
  cafeName,
  phone,
}: {
  setup: SetupLink;
  ownerName: string;
  cafeName: string;
  phone?: string | null;
}) {
  return (
    <section
      aria-label="Set-up link"
      className="flex flex-col gap-3 rounded-lg border border-accent/40 bg-accent-soft p-4"
    >
      <div>
        <h3 className="font-semibold">Send {ownerName} their set-up link</h3>
        <p className="text-sm text-ink-2">
          It signs {setup.email} in once and asks them to choose a password. It expires in about an
          hour; make a new one from the café&rsquo;s page if it does.
        </p>
      </div>
      <input
        readOnly
        aria-label="Set-up link"
        value={setup.link}
        onFocus={(e) => {
          e.target.select();
        }}
        className="num h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(setup.link).then(() => {
              toast({ title: 'Link copied', tone: 'success' });
            });
          }}
        >
          <Icon icon={Copy} size={16} />
          Copy link
        </Button>
        <Button size="sm" variant="primary" asChild>
          <a
            href={whatsAppSetup(setup.link, ownerName, cafeName, phone)}
            target="_blank"
            rel="noreferrer"
          >
            <Icon icon={MessageCircle} size={16} />
            Send on WhatsApp
          </a>
        </Button>
      </div>
    </section>
  );
}
