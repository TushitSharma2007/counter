import { brand } from '@repo/config/brand';
import type { StampPoint } from '@repo/db';
import { MIRROR_PLACEHOLDER, ntagCommands } from '@repo/loyalty-core';
import { Button, Dialog, DialogContent, Icon, Switch, toast } from '@repo/ui';
import { Copy } from 'lucide-react';
import { useState } from 'react';

/** The link written on a stamp's tag; the tag fills in its UID and tap count on every tap. */
function stampLink(point: Pick<StampPoint, 'id' | 'token'>): string {
  return `${brand.stampLinkOrigin}/s/${point.id}?t=${point.token}&${MIRROR_PLACEHOLDER}`;
}

function CopyLine({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{label}</span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(text).then(
              () => {
                toast({ title: 'Copied', tone: 'success' });
              },
              () => {
                toast({ title: 'Couldn’t copy. Select the text and copy it.', tone: 'danger' });
              },
            );
          }}
        >
          <Icon icon={Copy} size={16} />
          Copy
        </Button>
      </div>
      <code className="num block max-h-40 overflow-y-auto rounded-md bg-sunken p-3 text-sm break-all select-all">
        {text}
      </code>
    </div>
  );
}

/** How to write one NFC stamp from a phone, with NFC Tools (docs/NFC_STAMP_HARDWARE.md §3.1). */
export function TagDialog({
  point,
  onClose,
}: {
  point: StampPoint | undefined;
  onClose: () => void;
}) {
  const [rewrite, setRewrite] = useState(false);
  const password = point?.tagPassword ?? undefined;
  const plan = point
    ? ntagCommands({
        url: stampLink(point),
        ...(password ? { password, pack: '0000' } : {}),
        ...(rewrite && password ? { currentPassword: password } : {}),
      })
    : undefined;
  const [check, ...writes] = plan?.commands ?? [];

  return (
    <Dialog
      open={point !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          setRewrite(false);
          onClose();
        }
      }}
    >
      {point && plan ? (
        <DialogContent
          title={`Write “${point.label}”`}
          description="With NFC Tools, on any phone"
          size="lg"
        >
          <ol className="flex list-decimal flex-col gap-4 pl-5">
            <li>
              Open NFC Tools, then <strong>Other</strong>, then{' '}
              <strong>Advanced NFC commands</strong>.
            </li>
            <li>
              <div className="flex flex-col gap-2">
                <span>
                  Send this and hold the tag to the phone. A new tag answers starting{' '}
                  <code className="num">04 00 00 FF 00 05 00 00</code>. Anything else: stop.
                </span>
                <CopyLine label="Check" text={check ?? ''} />
              </div>
            </li>
            <li>
              <div className="flex flex-col gap-2">
                <span>
                  Send all of this in one go, holding the tag still. Every line answers{' '}
                  <code className="num">0A</code>.
                </span>
                <CopyLine label="Write" text={writes.join(',')} />
              </div>
            </li>
            <li>
              Tap the tag with a phone. It opens your loyalty card, and the counter shows the stamp
              to approve.
            </li>
          </ol>
          {password ? (
            <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
              <Switch
                label="This tag was written before"
                text="This tag was written before"
                checked={rewrite}
                onChange={setRewrite}
              />
              <p className="text-sm text-ink-2">
                The tag keeps a password, <span className="num">{password}</span>, so nobody else
                can change it. Switch this on to write over a tag that already has it.
              </p>
            </div>
          ) : null}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
