import { cx, formatINR } from '@repo/ui';
import type { ExecLine, ExecSection } from './executive.ts';

function figure(line: ExecLine): string {
  if (line.paise !== undefined) {
    return `${line.minus && line.paise > 0 ? '− ' : ''}${formatINR(line.paise, { decimals: 'always' })}`;
  }
  return String(line.count ?? '');
}

/** The executive report: sections of label and amount, like a ledger page. */
export function ExecutiveSummary({ sections }: { sections: ExecSection[] }) {
  return (
    <div className="grid gap-x-12 gap-y-6 md:grid-cols-2">
      {sections.map((section) => (
        <section key={section.title} aria-label={section.title} className="break-inside-avoid">
          <h3 className="border-b border-line-strong pb-1 text-sm font-semibold tracking-wide text-ink-2 uppercase">
            {section.title}
          </h3>
          <dl>
            {section.lines.map((line) => (
              <div
                key={line.label}
                className={cx(
                  'flex items-baseline justify-between gap-4 border-b border-line py-1.5',
                  line.strong && 'font-semibold',
                )}
              >
                <dt className={cx(line.warn && 'text-warning')}>
                  {line.label}
                  {line.note ? <span className="text-sm text-ink-2"> · {line.note}</span> : null}
                </dt>
                <dd className={cx('num', line.warn && 'text-warning')}>{figure(line)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
