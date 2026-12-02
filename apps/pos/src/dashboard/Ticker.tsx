import { formatINR } from '@repo/ui';
import { useEffect, useRef, useState } from 'react';

/** A rupee figure that ticks to its new value in 200 ms when a bill lands (none if motion is reduced). */
export function Ticker({ paise, className }: { paise: number; className?: string }) {
  const [shown, setShown] = useState(paise);
  const from = useRef(paise);

  useEffect(() => {
    const start = from.current;
    from.current = paise;
    if (start === paise || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const id = requestAnimationFrame(() => {
        setShown(paise);
      });
      return () => {
        cancelAnimationFrame(id);
      };
    }
    const began = performance.now();
    let id = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 200);
      setShown(Math.round(start + (paise - start) * (1 - (1 - t) ** 3)));
      if (t < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(id);
    };
  }, [paise]);

  // Mid-tick values can have paise; round to whole rupees until it lands.
  const value = shown === paise ? paise : Math.round(shown / 100) * 100;
  return <span className={className}>{formatINR(value)}</span>;
}
