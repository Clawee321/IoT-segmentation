/* Komponenty bazowe interfejsu (bez logiki modelu). */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { CircleAlert, Info, X } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ');

// ---------------------------------------------------------------------------
// Układ
// ---------------------------------------------------------------------------

export function Card({ title, subtitle, actions, children, className, pad = true }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <section className={cx('rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(0,0,0,.04)]', className)}>
      {(title || actions) && (
        <header className={cx('flex flex-wrap items-start justify-between gap-x-4 gap-y-2', pad ? 'px-5 pt-4' : 'px-5 py-4 border-b border-line')}>
          <div className="min-w-0">
            {title && <h3 className="text-[15px] font-semibold leading-snug">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {pad ? <div className={cx('px-5 pb-5', title || actions ? 'pt-3' : 'pt-5')}>{children}</div> : children}
    </section>
  );
}

export function PageHeader({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {lead && <p className="mt-1.5 text-muted">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex flex-wrap items-baseline justify-between gap-2 first:mt-0">
      <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
      {hint && <p className="text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Przyciski i formularze
// ---------------------------------------------------------------------------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({ variant = 'secondary', size = 'md', icon, children, className, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; icon?: ReactNode }) {
  const v: Record<Variant, string> = {
    primary: 'bg-primary text-on-primary border-transparent hover:opacity-90',
    secondary: 'bg-surface text-ink border-line hover:bg-surface-2',
    ghost: 'bg-transparent text-ink border-transparent hover:bg-surface-2',
    danger: 'bg-surface text-bad border-line hover:bg-bad-soft',
  };
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium whitespace-nowrap transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        v[variant], className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-1.5', className)}>
      <span className="text-[13px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="text-[12.5px] text-muted">{hint}</span>}
    </label>
  );
}

export function Select<T extends string>({ value, onChange, options, disabled, id, ariaLabel }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; group?: string }[];
  disabled?: boolean; id?: string; ariaLabel?: string;
}) {
  const groups = [...new Set(options.map(o => o.group ?? ''))];
  const opt = (o: { value: T; label: string }) => <option key={o.value} value={o.value}>{o.label}</option>;
  return (
    <select id={id} aria-label={ariaLabel} className="field-input" value={value} disabled={disabled}
      onChange={e => onChange(e.target.value as T)}>
      {groups.length > 1
        ? groups.map(g => <optgroup key={g} label={g}>{options.filter(o => (o.group ?? '') === g).map(opt)}</optgroup>)
        : options.map(opt)}
    </select>
  );
}

export function Checkbox({ checked, onChange, children, hint }: {
  checked: boolean; onChange: (v: boolean) => void; children: ReactNode; hint?: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 shrink-0" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>
        {children}
        {hint && <span className="block text-[12.5px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, ariaLabel }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; ariaLabel: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map(o => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors',
            o.value === value ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Znaczniki
// ---------------------------------------------------------------------------

export function Badge({ children, tone = 'neutral', title }: {
  children: ReactNode; tone?: 'neutral' | 'good' | 'bad' | 'warn' | 'accent'; title?: string;
}) {
  const t = {
    neutral: 'bg-surface-2 text-muted',
    good: 'bg-good-soft text-good',
    bad: 'bg-bad-soft text-bad',
    warn: 'bg-warn-soft text-warn',
    accent: 'bg-accent-soft text-accent',
  }[tone];
  return <span title={title} className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap', t)}>{children}</span>;
}

/** Oznaczenie wartości nieskalibrowanej; pełne źródło w podpowiedzi. */
export function Assumption({ source, short }: { source?: string; short?: boolean }) {
  return (
    <span title={source || 'Wartość bez źródła – do kalibracji (docs/model.md §9)'}
      className="inline-flex items-center rounded border border-warn/40 bg-warn-soft px-1 text-[11px] font-semibold tracking-wide text-warn">
      {short ? 'Z' : 'ZAŁOŻENIE'}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Komunikaty
// ---------------------------------------------------------------------------

export function Alert({ tone = 'error', title, children }: { tone?: 'error' | 'warn' | 'info'; title?: ReactNode; children?: ReactNode }) {
  const t = {
    error: 'border-bad/30 bg-bad-soft text-ink',
    warn: 'border-warn/30 bg-warn-soft text-ink',
    info: 'border-line bg-surface-2 text-ink',
  }[tone];
  const Icon = tone === 'info' ? Info : CircleAlert;
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={cx('flex gap-3 rounded-xl border px-4 py-3 text-sm', t)}>
      <Icon size={18} className={cx('mt-0.5 shrink-0', tone === 'error' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-muted')} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(title ? 'mt-1' : null, 'text-[13.5px]')}>{children}</div>}
      </div>
    </div>
  );
}

export function ErrorList({ errors }: { errors: string[] }) {
  return <ul className="list-disc space-y-0.5 pl-5">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>;
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx('inline-block size-2 rounded-full bg-accent pulse-dot', className)} />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-muted">{children}</div>;
}

/** Ikona „i” z objaśnieniem pokazywanym po najechaniu lub fokusie. */
export function InfoTip({ children, label = 'Objaśnienie' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-describedby={open ? id : undefined}
        className="inline-flex size-5 items-center justify-center rounded-full text-muted hover:text-ink"
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
        <Info size={14} />
      </button>
      {open && (
        <span id={id} role="tooltip"
          className="absolute top-6 left-1/2 z-50 w-72 -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 text-[12.5px] font-normal leading-relaxed text-ink shadow-lg">
          {children}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Panel boczny
// ---------------------------------------------------------------------------

export function Drawer({ open, onClose, title, children, label }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/25" onClick={onClose} aria-hidden />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
        className="relative flex h-full w-full max-w-[560px] flex-col border-l border-line bg-bg shadow-2xl outline-none">
        <div className="flex items-start gap-3 border-b border-line bg-surface px-5 py-4">
          <div className="min-w-0 flex-1">{title}</div>
          <button type="button" onClick={onClose} aria-label="Zamknij panel"
            className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Liczby
// ---------------------------------------------------------------------------

/** Kafelek z jedną wartością; `delta` – różnica względem wariantu A (już sformatowana). */
export function Stat({ label, value, detail, delta, help }: {
  label: string; value: ReactNode; detail?: ReactNode; delta?: { text: string; better: boolean | null } | null; help?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="flex items-center gap-1 text-[13px] text-muted">
        <span>{label}</span>
        {help && <InfoTip label={`Co oznacza: ${label}`}>{help}</InfoTip>}
      </div>
      <div className="mt-1 text-[26px] font-semibold leading-tight tracking-tight">{value}</div>
      {detail && <div className="mt-0.5 text-[13px] text-muted">{detail}</div>}
      {delta && (
        <div className={cx('mt-1.5 text-[12.5px] font-medium', delta.better == null ? 'text-muted' : delta.better ? 'text-good' : 'text-bad')}>
          {delta.text}
        </div>
      )}
    </div>
  );
}
