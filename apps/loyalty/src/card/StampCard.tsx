// The card itself: a row of slots, each stamped mark pressed in at a slightly different angle, as a
// real rubber stamp would leave it. The newest stamps can arrive with the stamp animation
// (CLAUDE.md §6.5): Web Animations API, no library, about 900 ms, a fade under reduced motion.
import { Bean, Coffee, Leaf, Star, type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';

export interface CardDesign {
  cardName: string;
  bgColor: string;
  inkColor: string;
  stampIcon: 'cup' | 'bean' | 'leaf' | 'star' | 'logo';
  slotsShape: 'circle' | 'square';
}

const ICONS: Record<CardDesign['stampIcon'], LucideIcon> = {
  cup: Coffee,
  bean: Bean,
  leaf: Leaf,
  star: Star,
  logo: Coffee,
};

/** An uneven ring, like ink from a rubber stamp: never a perfect circle. */
const RING =
  'M50 6c13 0 24 5 32 14 8 9 12 19 12 31 0 12-5 22-13 30-8 8-19 13-31 13-12 0-23-4-31-12C11 74 6 63 6 51 6 38 10 27 19 19 27 11 38 6 50 6Z';

/** Same angle for the same slot every time the card is drawn. */
const tilt = (i: number) => (((i * 37) % 17) - 8) * 1.1;

function Mark({ design, index }: { design: CardDesign; index: number }) {
  const Icon = ICONS[design.stampIcon];
  return (
    <svg
      viewBox="0 0 100 100"
      className="size-full"
      style={{ transform: `rotate(${String(tilt(index))}deg)`, color: design.inkColor }}
      aria-hidden
    >
      <path d={RING} fill="currentColor" opacity={0.1} />
      <path d={RING} fill="none" stroke="currentColor" strokeWidth={5} opacity={0.85} />
      <Icon x={27} y={27} width={46} height={46} strokeWidth={2.2} />
    </svg>
  );
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function StampCard({
  design,
  slots,
  filled,
  arriving = 0,
  onArrived,
}: {
  design: CardDesign;
  slots: number;
  filled: number;
  /** How many of the filled slots to stamp in now, with the animation. */
  arriving?: number;
  onArrived?: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const marks = useRef<(HTMLDivElement | null)[]>([]);
  const shown = Math.min(filled, slots);
  const first = Math.max(0, shown - arriving);

  useEffect(() => {
    if (arriving <= 0) return;
    const targets = marks.current.slice(first, shown).filter((m) => m !== null);
    if (targets.length === 0) return;
    let cancelled = false;
    const run = async () => {
      for (const [n, mark] of targets.entries()) {
        if (cancelled) return;
        if (reducedMotion()) {
          await mark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'both' })
            .finished;
          continue;
        }
        // Not on iPhone, which has no vibration API for pages.
        if (n === 0 && 'vibrate' in navigator) navigator.vibrate([12, 40, 18]);
        // The stamp drops in, overshoots a little as it presses, and lifts away leaving the ink.
        const drop = mark.animate(
          [
            { transform: 'translateY(-56px) scale(1.6)', opacity: 0, filter: 'blur(2px)' },
            { transform: 'translateY(0) scale(0.92)', opacity: 1, filter: 'blur(0)', offset: 0.45 },
            { transform: 'translateY(0) scale(1.03)', opacity: 1, offset: 0.62 },
            { transform: 'translateY(0) scale(1)', opacity: 1 },
          ],
          { duration: 900, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'both' },
        );
        // The ink spreads out from the middle as the stamp lands.
        mark.animate(
          [
            { clipPath: 'circle(18% at 50% 50%)' },
            { clipPath: 'circle(18% at 50% 50%)', offset: 0.4 },
            { clipPath: 'circle(75% at 50% 50%)' },
          ],
          { duration: 900, easing: 'ease-out', fill: 'both' },
        );
        // The card gives a little under the press.
        card.current?.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1)', offset: 0.42 },
            { transform: 'scale(0.985, 0.975)', offset: 0.5 },
            { transform: 'scale(1)' },
          ],
          { duration: 900, easing: 'ease-out' },
        );
        await drop.finished;
      }
      if (!cancelled) onArrived?.();
    };
    void run().catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Runs once per arrival; the callback is not a reason to stamp again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arriving, first, shown]);

  return (
    <div
      ref={card}
      role="img"
      aria-label={`${design.cardName}: ${String(shown)} of ${String(slots)} stamps`}
      className="rounded-md border border-line p-5 shadow-float"
      style={{ backgroundColor: design.bgColor }}
    >
      <p className="font-display text-xl font-semibold" style={{ color: design.inkColor }}>
        {design.cardName}
      </p>
      <div className="mt-4 grid grid-cols-5 gap-3">
        {Array.from({ length: slots }, (_, i) => (
          <div
            key={i}
            className={
              design.slotsShape === 'square'
                ? 'relative aspect-square rounded-sm border border-dashed'
                : 'relative aspect-square rounded-full border border-dashed'
            }
            style={{ borderColor: `${design.inkColor}55` }}
          >
            {i < shown ? (
              <div
                ref={(el) => {
                  marks.current[i] = el;
                }}
                className="absolute inset-[-6%]"
                style={i >= first && arriving > 0 ? { opacity: 0 } : undefined}
              >
                <Mark design={design} index={i} />
              </div>
            ) : (
              <span
                className="num absolute inset-0 grid place-items-center text-sm"
                style={{ color: `${design.inkColor}88` }}
              >
                {i + 1}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
