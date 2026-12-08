import { useId, type ComponentProps } from 'react';
import { cx } from '../cx.ts';

export interface TextareaProps extends ComponentProps<'textarea'> {
  label: string;
  hint?: string;
}

/** Several lines of text, such as the steps for making a drink. Styled like Input. */
export function Textarea({ label, hint, className, id, rows = 5, ...props }: TextareaProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const noteId = `${fieldId}-note`;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={fieldId} className="text-sm font-medium text-ink-2">
        {label}
      </label>
      <textarea
        id={fieldId}
        rows={rows}
        aria-describedby={hint ? noteId : undefined}
        className={cx(
          'w-full resize-y rounded-md border border-line-strong bg-surface px-3 py-2.5 text-base text-ink',
          'outline-none placeholder:text-ink-3 focus:outline-2 focus:outline-offset-1 focus:outline-accent',
        )}
        {...props}
      />
      {hint ? (
        <p id={noteId} className="text-sm text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
