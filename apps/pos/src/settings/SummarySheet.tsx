import {
  addSummaryEmail,
  createTelegramLink,
  fetchDailySummary,
  fetchSummaryServices,
  fetchSummarySetup,
  removeSummaryRecipient,
  saveSendHour,
  sendTestSummary,
  type SummaryRecipient,
  type SummarySetup,
} from '@repo/db';
import { currentDay, hourLabel, sendsDayBefore, summaryText, telegramLink } from '@repo/notify';
import { Button, cx, Icon, Input, Select, Sheet, SheetContent, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Send, X } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const shortDay = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function lastText(last: SummaryRecipient['last']): { text: string; bad: boolean } {
  if (!last) return { text: 'Nothing sent yet', bad: false };
  const day = shortDay.format(new Date(`${last.day}T00:00:00Z`));
  if (last.status === 'sent') return { text: `Sent ${when.format(new Date(last.at))}`, bad: false };
  if (last.status === 'sending') return { text: `Sending ${day}…`, bad: false };
  return { text: `${day}: not sent. ${last.error ?? ''}`.trim(), bad: true };
}

/** Where and when the owner gets the day's numbers: Telegram chats, email, the hour. */
export function SummarySheet({
  orgId,
  open,
  onClose,
}: {
  orgId: string | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  // A Telegram link made, and how many chats there were then: waiting until one more appears.
  const [asked, setAsked] = useState<{ link: string; chats: number }>();
  const chatsIn = (rs: SummaryRecipient[] | undefined) =>
    rs?.filter((r) => r.channel === 'telegram').length ?? 0;
  const setup = useQuery({
    queryKey: ['summary-setup', orgId],
    enabled: open && orgId !== undefined,
    queryFn: () => fetchSummarySetup(db, orgId ?? ''),
    // While the owner is off in Telegram, look for the chat to appear.
    refetchInterval: (q) =>
      asked !== undefined && chatsIn(q.state.data?.recipients) <= asked.chats ? 3_000 : false,
  });
  const services = useQuery({
    queryKey: ['summary-services'],
    enabled: open,
    staleTime: 10 * 60_000,
    queryFn: () => fetchSummaryServices(db),
  });
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const [busy, setBusy] = useState<'email' | 'telegram' | 'test'>();
  const [preview, setPreview] = useState<string>();

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['summary-setup', orgId] });
  };

  const telegram = setup.data?.recipients.filter((r) => r.channel === 'telegram') ?? [];
  const emails = setup.data?.recipients.filter((r) => r.channel === 'email') ?? [];
  const bot = services.data?.telegramBot ?? null;

  const link = asked !== undefined && telegram.length <= asked.chats ? asked.link : undefined;

  const connect = async () => {
    if (!orgId || !bot) return;
    setBusy('telegram');
    try {
      const code = await createTelegramLink(db, orgId);
      setAsked({ link: telegramLink(bot, code), chats: telegram.length });
    } catch {
      toast({ title: 'Couldn’t make a link', description: 'Try again.', tone: 'danger' });
    } finally {
      setBusy(undefined);
    }
  };

  const addEmail = async () => {
    if (!orgId) return;
    setBusy('email');
    setEmailError(undefined);
    try {
      await addSummaryEmail(db, orgId, email);
      setEmail('');
      refresh();
    } catch (e) {
      const issue = (e as { issues?: { message: string }[] }).issues?.[0]?.message;
      setEmailError(issue ?? (e instanceof Error ? e.message : 'Couldn’t add it'));
    } finally {
      setBusy(undefined);
    }
  };

  const remove = async (r: SummaryRecipient) => {
    try {
      await removeSummaryRecipient(db, r.id);
      refresh();
      toast({ title: r.channel === 'email' ? `${r.address} removed` : 'Chat removed' });
    } catch {
      toast({ title: 'Couldn’t remove it', tone: 'danger' });
    }
  };

  const test = async () => {
    if (!orgId) return;
    setBusy('test');
    try {
      const results = await sendTestSummary(db, orgId);
      const sent = results.filter((r) => r.status === 'sent').length;
      const notSent = results.filter((r) => r.status !== 'sent');
      toast({
        title: sent > 0 ? `Test sent to ${sent} of ${results.length}` : 'Test not sent',
        ...(notSent.length > 0
          ? { description: notSent.map((r) => `${r.address}: ${r.error ?? r.status}`).join('; ') }
          : {}),
        tone: notSent.length === 0 ? 'success' : 'danger',
      });
    } catch (e) {
      toast({
        title: 'Test not sent',
        description: e instanceof Error ? e.message : '',
        tone: 'danger',
      });
    } finally {
      setBusy(undefined);
    }
  };

  const showPreview = async () => {
    if (!orgId || !setup.data) return;
    try {
      const s = await fetchDailySummary(db, orgId, currentDay(new Date(), setup.data.dayCloseHour));
      setPreview(summaryText(s));
    } catch {
      toast({ title: 'Couldn’t load the preview', tone: 'danger' });
    }
  };

  const dayCloseHour = setup.data?.dayCloseHour ?? 4;
  const hours = Array.from({ length: 24 }, (_, h) => (h + dayCloseHour) % 24).map((h) => ({
    value: String(h),
    label: `${hourLabel(h)} · ${sendsDayBefore(h, dayCloseHour) ? 'the day before' : 'that day'}`,
  }));

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setAsked(undefined);
          setPreview(undefined);
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        title="Daily summary"
        description="Sales, payments, day close, top items and low stock, once a day."
        footer={
          <Button
            size="lg"
            className="w-full"
            busy={busy === 'test'}
            disabled={(setup.data?.recipients.length ?? 0) === 0}
            onClick={() => void test()}
          >
            <Icon icon={Send} size={18} />
            Send a test now
          </Button>
        }
      >
        {setup.isPending ? <p className="text-ink-2">Loading…</p> : null}
        {setup.data ? (
          <div className="flex flex-col gap-7">
            <Select
              label="Send it at"
              value={String(setup.data.sendHour)}
              options={hours}
              onChange={(e) => {
                if (!orgId) return;
                const hour = Number(e.target.value);
                // Shown at once; the server's answer replaces it.
                queryClient.setQueryData<SummarySetup>(['summary-setup', orgId], (old) =>
                  old ? { ...old, sendHour: hour } : old,
                );
                saveSendHour(db, orgId, hour)
                  .then(() => {
                    refresh();
                    toast({ title: `Daily summary at ${hourLabel(hour)}` });
                  })
                  .catch(() => {
                    refresh();
                    toast({ title: 'Couldn’t save the time', tone: 'danger' });
                  });
              }}
            />

            <section aria-labelledby="summary-telegram" className="flex flex-col gap-3">
              <h3 id="summary-telegram" className="font-semibold">
                Telegram
              </h3>
              <RecipientList
                recipients={telegram}
                name={(r) => r.label ?? 'Telegram chat'}
                onRemove={(r) => void remove(r)}
              />
              {bot === null && services.isSuccess ? (
                <p className="text-sm text-ink-2">
                  Telegram isn&rsquo;t switched on yet. Email works meanwhile.
                </p>
              ) : link ? (
                <div className="flex flex-col gap-2 rounded-md bg-sunken p-3">
                  <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-12 items-center justify-center rounded-md bg-ink px-4 font-semibold text-canvas"
                  >
                    Open Telegram and tap Start
                  </a>
                  <p className="text-sm text-ink-2">
                    The link works once, for 10 minutes. This page shows the chat when it&rsquo;s
                    connected. Add the bot to a group to send it to everyone in the group.
                  </p>
                </div>
              ) : (
                <Button
                  className="self-start"
                  busy={busy === 'telegram'}
                  disabled={!bot || telegram.length >= 5}
                  onClick={() => void connect()}
                >
                  Connect Telegram
                </Button>
              )}
            </section>

            <section aria-labelledby="summary-email" className="flex flex-col gap-3">
              <h3 id="summary-email" className="font-semibold">
                Email
              </h3>
              <RecipientList
                recipients={emails}
                name={(r) => r.address}
                onRemove={(r) => void remove(r)}
              />
              {emails.length < 5 ? (
                <form
                  noValidate
                  className="flex items-start gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addEmail();
                  }}
                >
                  <Input
                    label="Email address"
                    hideLabel
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="owner@example.com"
                    className="flex-1"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailError(undefined);
                    }}
                    {...(emailError ? { error: emailError } : {})}
                  />
                  <Button type="submit" busy={busy === 'email'} disabled={email.trim() === ''}>
                    <Icon icon={Mail} size={18} />
                    Add
                  </Button>
                </form>
              ) : null}
              {services.data?.email === false ? (
                <p className="text-sm text-ink-2">
                  Email isn&rsquo;t switched on yet. Addresses are kept and get it once it is.
                </p>
              ) : null}
            </section>

            <section className="flex flex-col gap-2 border-t border-line pt-5">
              {preview ? (
                <>
                  <h3 className="font-semibold">So far today</h3>
                  <pre className="num rounded-md bg-sunken p-3 text-sm whitespace-pre-wrap text-ink [font-family:var(--font-ui)]">
                    {preview}
                  </pre>
                </>
              ) : (
                <Button
                  variant="ghost"
                  className="-ml-2 self-start"
                  onClick={() => void showPreview()}
                >
                  Preview today&rsquo;s summary
                </Button>
              )}
            </section>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function RecipientList({
  recipients,
  name,
  onRemove,
}: {
  recipients: SummaryRecipient[];
  name: (r: SummaryRecipient) => string;
  onRemove: (r: SummaryRecipient) => void;
}) {
  if (recipients.length === 0) return null;
  return (
    <ul className="rounded-lg border border-line bg-surface">
      {recipients.map((r) => {
        const last = lastText(r.last);
        return (
          <li
            key={r.id}
            className="flex items-center gap-3 border-b border-line py-2 pr-1 pl-3 last:border-0"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{name(r)}</p>
              <p className={cx('truncate text-sm', last.bad ? 'text-danger' : 'text-ink-2')}>
                {last.text}
              </p>
            </div>
            <button
              type="button"
              aria-label={`Remove ${name(r)}`}
              onClick={() => {
                onRemove(r);
              }}
              className="grid size-12 shrink-0 place-items-center rounded-md text-ink-2 active:bg-sunken"
            >
              <Icon icon={X} size={18} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
