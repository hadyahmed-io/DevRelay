import {
  ButtonHTMLAttributes, Children, cloneElement, FormEvent, isValidElement, ReactElement, ReactNode, useEffect, useId, useRef, useState,
} from 'react';
import { X } from 'lucide-react';
import { errorText } from '../lib/api';
import { refresh } from '../lib/data';
import { useApp } from '../lib/store';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: 'solid' | 'plain' | 'quiet' | 'danger';
  busy?: boolean;
  icon?: ReactNode;
}
export function Button({ kind = 'plain', busy, icon, children, className = '', disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} className={`btn btn-${kind} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" {...rest} className={`icon-btn ${rest.className ?? ''}`} aria-label={label} title={label}>
      {children}
    </button>
  );
}

/** A label, its control and an optional hint, wired together for screen readers. */
export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const control = Children.only(children);
  return (
    <div className={`field${wide ? ' field-wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {isValidElement(control)
        ? cloneElement(control as ReactElement<Record<string, unknown>>, { id, 'aria-describedby': hint ? `${id}-hint` : undefined })
        : control}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

export function Check({ label, hint, ...rest }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="check">
      <input type="checkbox" id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      </div>
    </div>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      dialog.close();
      before?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' dialog-wide' : ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <IconButton label="Close" onClick={onClose}><X size={18} /></IconButton>
      </header>
      {children}
    </dialog>
  );
}

interface FormProps {
  children: ReactNode;
  submit: string;
  /** Receives the form's values. An error thrown here is shown above the buttons. */
  onSubmit(values: Record<string, FormDataEntryValue | undefined>): Promise<unknown>;
  done?: string;
  onDone?(): void;
  onCancel?(): void;
  extra?: ReactNode;
  disabled?: boolean;
}
export function Form({ children, submit, onSubmit, done, onDone, onCancel, extra, disabled }: FormProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(Object.fromEntries(new FormData(event.currentTarget)));
      if (done) useApp.getState().toast(done);
      void refresh();
      onDone?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={handle}>
      <div className="form-body">{children}</div>
      <footer className="form-foot">
        {error && <p className="form-error" role="alert">{error}</p>}
        {extra}
        {onCancel && <Button kind="quiet" onClick={onCancel}>Cancel</Button>}
        <Button kind="solid" type="submit" busy={busy} disabled={disabled}>{submit}</Button>
      </footer>
    </form>
  );
}

/** Asks before something that cannot be undone. */
export function Confirm({ title, text, action, onConfirm, onClose, done }: {
  title: string; text: ReactNode; action: string; onConfirm(): Promise<unknown>; onClose(): void; done?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="form-body"><p className="prose">{text}</p></div>
      <footer className="form-foot">
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button kind="quiet" onClick={onClose} data-autofocus>Cancel</Button>
        <Button
          kind="danger"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
              if (done) useApp.getState().toast(done);
              onClose();
              void refresh();
            } catch (err) {
              setError(errorText(err));
              setBusy(false);
            }
          }}
        >
          {action}
        </Button>
      </footer>
    </Dialog>
  );
}

/** A button that opens a panel under it. Closes on Escape, on a click outside, and on choosing a link or button marked data-close. */
export function Popover({ label, button, children, className = '', align = 'end' }: {
  label: string; button: ReactNode; children: ReactNode; className?: string; align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="popover-root" ref={root} onBlur={(event) => {
      if (event.relatedTarget && !root.current?.contains(event.relatedTarget as Node)) setOpen(false);
    }}>
      <button ref={trigger} type="button" className={className} aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && (
        <div id={id} className={`popover popover-${align}`} onClick={(event) => {
          if ((event.target as HTMLElement).closest('a, [data-close]')) setOpen(false);
        }}>
          {children}
        </div>
      )}
    </div>
  );
}

export function Tabs<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange(value: NoInfer<T>): void; options: Array<[NoInfer<T>, string]>;
}) {
  return (
    <div className="switch" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export function Toasts() {
  const toasts = useApp((state) => state.toasts);
  const dismiss = useApp((state) => state.dismiss);
  return (
    <div className="toasts" role="region" aria-label="Messages from DevRelay" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast${toast.isError ? ' toast-error' : ''}`} role={toast.isError ? 'alert' : undefined}>
          <p>{toast.text}</p>
          <IconButton label="Dismiss" onClick={() => dismiss(toast.id)}><X size={16} /></IconButton>
        </div>
      ))}
    </div>
  );
}

export function CopyText({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLElement>(null);
  return (
    <div className="copy">
      <code ref={box} tabIndex={0} aria-label={label}>{text}</code>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            getSelection()?.selectAllChildren(box.current!);
          }
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}
