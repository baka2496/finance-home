import {
  Children,
  Fragment,
  type ChangeEvent,
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  isValidElement,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { CalendarCheck, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Eraser, Loader2, Minus, Plus, X } from "lucide-react";
import { createPortal } from "react-dom";
import { twMerge } from "tailwind-merge";
import { useDarkMode } from "./chartTheme";
import { taipeiDateInputValue, taipeiMonthInputValue } from "./date";
import { Appear, Swap } from "./motion";

export const cn = (...values: (string | false | null | undefined)[]) =>
  twMerge(values.filter(Boolean).join(" "));

export function Card({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLElement>) {
  return (
    <section {...props} className={cn("rounded-3xl bg-card", className)}>
      {children}
    </section>
  );
}

/**
 * One line of a card: what it is, a quiet second line, and its buttons on the same line.
 * Use it instead of a box inside the card (2026-12-24: "doesn't this look bloated?").
 */
export function InfoRow({ title, note, warning = false, children, className }: {
  title: ReactNode;
  note?: ReactNode;
  warning?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-11 min-w-0 items-center gap-3", className)}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-800">{title}</p>
        {note && <p className={cn("mt-0.5 text-xs leading-4 tabular-nums", warning ? "text-amber-700" : "text-slate-400")}>{note}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1.5">{children}</div>}
    </div>
  );
}

/** Name on the left, figure on the right: a list of these replaces a grid of small tiles. */
export function Fact({ label, note, children }: { label: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 py-2">
      <dt className="shrink-0 text-xs text-slate-500">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-semibold tabular-nums text-slate-800">
        {children}
        {note && <span className="block text-xs font-normal text-slate-500">{note}</span>}
      </dd>
    </div>
  );
}

const figureIconTones = {
  green: "bg-emerald-50 text-emerald-700",
  red: "bg-red-50 text-red-600",
  accent: "bg-accent-soft text-accent",
  amber: "bg-amber-50 text-amber-600",
  slate: "bg-slate-100 text-slate-600",
};

/** The name of a part of a page. Always words: an icon alone had to be guessed (2027-01-01). */
export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("shrink-0 text-[19px] font-bold leading-snug text-ink", className)}>{children}</h2>;
}

/** A large amount with the currency ("NT$", "USD") a little smaller in front of the number. */
export function Amount({ value, className }: { value: string; className?: string }) {
  // "−NT$1,280": the minus moves next to the digits, a big sign in front of a small mark looked broken.
  const taiwan = /^([−+]?)NT\$(.*)$/.exec(value);
  const foreign = /^([A-Z]{3,5}) (.*)$/.exec(value);
  if (!taiwan && !foreign) return <span className={className}>{value}</span>;
  const [currency, digits] = taiwan ? ["NT$", `${taiwan[1]}${taiwan[2]}`] : [foreign![1], foreign![2]];
  return (
    <span className={className}>
      <span data-currency className={cn("align-baseline text-[0.6em] font-semibold tracking-normal", taiwan ? "mr-[0.1em]" : "mr-[0.3em]")}>{currency}</span>
      {digits}
    </span>
  );
}

/**
 * One headline number: tinted icon, its name, a quiet note and the figure. On a phone that is one line
 * (inside `figure-list` the lines share one card); on a wider screen a small tile.
 * Buttons are icons only, but a number always shows its name (2026-12-22: "29,095" beside a pig said nothing).
 * Pass a 2-5 character `caption` when the full `label` is long; screen readers still get the full one.
 */
export function Figure({
  label,
  caption,
  value,
  subtext,
  tone = "ink",
  icon,
  iconTone = "accent",
  className,
}: {
  label: string;
  caption?: string;
  value: ReactNode;
  subtext?: ReactNode;
  tone?: "ink" | "positive" | "negative";
  icon: ReactNode;
  iconTone?: keyof typeof figureIconTones;
  className?: string;
}) {
  const tones = { ink: "text-ink", positive: "text-emerald-700", negative: "text-red-600" };
  const name = caption ? <><span aria-hidden="true">{caption}</span><span className="sr-only">{label}</span></> : label;
  return (
    <div className={cn("flex min-h-[52px] min-w-0 items-center gap-3 rounded-3xl bg-card px-4 py-2 sm:p-4", className)} data-figure>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg sm:size-9 sm:rounded-xl", figureIconTones[iconTone])}>{icon}</span>
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 sm:block">
        <p className="truncate text-base leading-6 text-ink sm:text-[13px] sm:leading-5 sm:text-slate-500" data-figure-name>{name}</p>
        <p className={cn("row-span-2 truncate text-right font-display text-[17px] font-semibold tabular-nums max-sm:[&_[data-currency]]:text-[1em] sm:text-left sm:text-2xl sm:tracking-tight", tones[tone])}>{typeof value === "string" ? <Amount value={value} /> : value}</p>
        {subtext && <p className="truncate text-xs text-slate-500">{subtext}</p>}
      </div>
    </div>
  );
}

/** Coloured dots with the name of each line or bar in a chart. */
export function ChartLegend({ items, className }: { items: { name: string; color: string }[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-3 text-xs text-slate-500", className)} aria-label="圖例">
      {items.map((item) => (
        <li key={item.name} className="flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: item.color }} />{item.name}</li>
      ))}
    </ul>
  );
}

/** A grid of Figure tiles. Pass column classes (e.g. "grid-cols-2 xl:grid-cols-4") per page. */
export function FigureRow({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <section aria-label={label} className={cn("mb-4 grid grid-cols-1 gap-3", className)}>
      {children}
    </section>
  );
}

/**
 * Buttons carry no visible words (2026-12-19 rule: the interface must be understood without reading).
 * Pass `icon` + `label`: the icon is what people see, the label is only read out by screen readers
 * and used as the accessible name. A small `badge` (a count) may sit on the icon.
 */
export function Button({
  variant = "primary",
  type = "button",
  className,
  icon,
  label,
  badge,
  busy = false,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: ReactNode;
  label?: string;
  badge?: number | string;
  busy?: boolean;
}) {
  const styles = {
    primary: "bg-forest text-white shadow-sm hover:bg-slate-800",
    secondary: "bg-white text-slate-700 ring-1 ring-slate-200/70 hover:bg-slate-50",
    ghost: "text-slate-600 hover:bg-slate-100",
    danger: "bg-red-50 text-red-700 hover:bg-red-100",
  };
  const iconOnly = icon !== undefined && label !== undefined;
  return (
    <button
      type={type}
      aria-label={iconOnly ? label : undefined}
      aria-busy={busy || undefined}
      data-icon-button={iconOnly ? "true" : undefined}
      className={cn(
        "relative inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50",
        iconOnly && "size-11 shrink-0 px-0",
        styles[variant],
        className,
      )}
      {...props}
    >
      {iconOnly ? <span className={cn("grid place-items-center", busy && "animate-pulse")} aria-hidden="true">{icon}</span> : children}
      {iconOnly && badge !== undefined && badge !== 0 && badge !== "" && (
        <span aria-hidden="true" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold leading-none text-white tabular-nums">{badge}</span>
      )}
    </button>
  );
}

export function Input({
  className,
  type,
  inputMode,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-11 min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-accent focus:ring-4 focus:ring-accent/10",
        className,
      )}
      type={type}
      inputMode={inputMode ?? (type === "number" ? "decimal" : undefined)}
      {...props}
    />
  );
}

type PickerInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

const normalizePickerValue = (value: PickerInputProps["value"] | PickerInputProps["defaultValue"]) =>
  typeof value === "string" ? value : "";

const notifyPickerChange = (
  onChange: PickerInputProps["onChange"],
  nextValue: string,
) => {
  if (!onChange) return;
  const target = { value: nextValue } as HTMLInputElement;
  onChange({ target, currentTarget: target } as ChangeEvent<HTMLInputElement>);
};

function trapFocus(event: KeyboardEvent, panel: HTMLElement | null) {
  if (!panel) return;
  const controls = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex="0"]'));
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (!first || !last) return;
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) {
    event.preventDefault(); first.focus();
  }
}

/**
 * A tap anywhere in a <label> presses the field inside it. Right for typing fields, wrong for these buttons:
 * the empty space beside one menu's name opened another menu, and an option that vanished when tapped counted
 * as a tap on the label, so the list reopened at once on iPhones (2027-01-02). Only the button itself opens it.
 */
function useOnlyOwnTaps(buttonRef: React.RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    const label = buttonRef.current?.closest("label");
    const ignoreLabelTap = (event: MouseEvent) => {
      const button = buttonRef.current;
      if (label?.control !== button || !(event.target instanceof Element) || button?.contains(event.target)) return;
      if (!event.target.closest("input, select, textarea, a")) event.preventDefault();
    };
    label?.addEventListener("click", ignoreLabelTap);
    return () => label?.removeEventListener("click", ignoreLabelTap);
  }, [buttonRef]);
}

type PickerPopoverProps = {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  title: string;
  estimatedHeight: number;
  onClose: () => void;
  children: ReactNode;
};

/** Mounted only while open, so opening and closing each have their transition. */
function PickerPopover({ open, ...props }: PickerPopoverProps) {
  return open ? createPortal(<PickerPanel {...props} />, document.body) : null;
}

function PickerPanel({ anchorRef, title, estimatedHeight, onClose, children }: Omit<PickerPopoverProps, "open">) {
  const [position, setPosition] = useState({ left: 12, top: 12, width: 320, compact: false });
  const panelRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      const compact = window.innerWidth < 640;
      if (!rect || compact) {
        setPosition({ left: 12, top: 12, width: Math.max(280, window.innerWidth - 24), compact });
        return;
      }
      const width = Math.min(320, window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const below = rect.bottom + 8;
      const top = below + estimatedHeight <= window.innerHeight
        ? below
        : Math.max(12, rect.top - estimatedHeight - 8);
      setPosition({ left, top, width, compact: false });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchorRef, estimatedHeight]);

  useEffect(() => {
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
        anchorRef.current?.focus();
      }
      if (event.key === "Tab") trapFocus(event, panelRef.current);
    };
    document.addEventListener("keydown", closeWithEscape, true);
    return () => document.removeEventListener("keydown", closeWithEscape, true);
  }, [anchorRef, onClose]);

  // Only on opening: onClose is a new function on every update, which took the cursor out of the year field after one digit.
  useEffect(() => panelRef.current?.focus(), []);

  return (
    <Appear
      motion="sheet"
      className="fixed inset-0 z-[120] bg-slate-950/15 sm:bg-transparent"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        ref={panelRef}
        data-picker-popover="true"
        tabIndex={-1}
        className={cn(
          "fixed border border-slate-200 bg-white p-4 text-slate-800 shadow-2xl outline-none",
          position.compact
            ? "motion-sheet inset-x-3 bottom-[calc(.75rem+env(safe-area-inset-bottom,0px))] rounded-3xl"
            : "motion-drop rounded-2xl",
        )}
        style={position.compact ? undefined : { left: position.left, top: position.top, width: position.width }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-3 flex items-center justify-between sm:hidden">
          <p className="text-sm font-semibold">{title}</p>
          <button
            type="button"
            className="flex size-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            aria-label="關閉日期選擇器"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </Appear>
  );
}

const pickerIconButton =
  "flex size-9 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 focus:outline-none focus:ring-4 focus:ring-accent/10";

export function DateInput({
  className,
  value,
  defaultValue,
  disabled,
  min,
  max,
  onChange,
  name,
  id,
  required,
  form,
  ...props
}: PickerInputProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState(normalizePickerValue(defaultValue));
  const rawValue = value === undefined ? uncontrolledValue : normalizePickerValue(value);
  const fallback = rawValue || taipeiDateInputValue();
  const parsed = fallback.split("-").map(Number);
  const [viewYear, setViewYear] = useState(parsed[0]);
  const [viewMonth, setViewMonth] = useState(parsed[1]);
  const [turn, setTurn] = useState<"left" | "right">("right");
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  useOnlyOwnTaps(anchorRef);
  const [year, month, day] = rawValue.split("-");
  const today = taipeiDateInputValue();
  const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
  const leadingDays = (new Date(viewYear, viewMonth - 1, 1).getDay() + 6) % 7;
  const displayValue = year && month && day
    ? `${year}年${Number(month)}月${Number(day)}日`
    : "選擇日期";

  useEffect(() => {
    if (!rawValue) return;
    const [nextYear, nextMonth] = rawValue.split("-").map(Number);
    setViewYear(nextYear);
    setViewMonth(nextMonth);
  }, [rawValue]);

  const commit = (nextValue: string) => {
    if (value === undefined) setUncontrolledValue(nextValue);
    notifyPickerChange(onChange, nextValue);
    setOpen(false);
  };
  const changeMonth = (offset: number) => {
    setTurn(offset < 0 ? "left" : "right");
    const next = new Date(viewYear, viewMonth - 1 + offset, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth() + 1);
  };

  return (
    <>
      <button
        ref={anchorRef}
        id={id}
        type="button"
        className={cn(
          "flex h-11 min-w-0 w-full max-w-full items-center rounded-xl border border-slate-200 bg-white px-3 text-left text-sm text-slate-800 outline-none transition hover:border-slate-300 focus:border-accent focus:ring-4 focus:ring-accent/10",
          disabled && "cursor-not-allowed opacity-50",
          className,
        )}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={props["aria-label"] || "選擇日期"}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={cn("min-w-0 flex-1 truncate", !rawValue && "text-slate-400")}>{displayValue}</span>
        <CalendarDays className="ml-3 shrink-0 text-slate-500" size={16} aria-hidden="true" />
      </button>
      <input type="hidden" name={name} value={rawValue} required={required} form={form} />
      <PickerPopover
        open={open}
        anchorRef={anchorRef}
        title="選擇日期"
        estimatedHeight={390}
        onClose={() => setOpen(false)}
      >
        <div className="flex items-center justify-between gap-2">
          <button type="button" className={pickerIconButton} aria-label="上一個月" onClick={() => changeMonth(-1)}>
            <ChevronLeft size={19} />
          </button>
          <div className="flex min-w-0 items-center gap-1">
            <input aria-label="跳至年份" type="number" min={1} max={9999} value={viewYear} className="h-9 w-20 rounded-lg border border-slate-200 px-2 text-sm" onChange={(event) => { const next = Number(event.target.value); if (next >= 1 && next <= 9999) setViewYear(next); }} />
            <Select aria-label="跳至月份" value={viewMonth} className="h-9 w-24 rounded-lg px-2 text-sm" onChange={(event) => setViewMonth(Number(event.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}月</option>)}</Select>
          </div>
          <button type="button" className={pickerIconButton} aria-label="下一個月" onClick={() => changeMonth(1)}>
            <ChevronRight size={19} />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-400">
          {['一', '二', '三', '四', '五', '六', '日'].map((label) => <span key={label} className="py-1">{label}</span>)}
        </div>
        <Swap id={`${viewYear}-${viewMonth}`} from={turn} resize className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: leadingDays }, (_, index) => <span key={`empty-${index}`} />)}
          {Array.from({ length: daysInMonth }, (_, index) => {
            const currentDay = index + 1;
            const dateValue = `${viewYear}-${String(viewMonth).padStart(2, "0")}-${String(currentDay).padStart(2, "0")}`;
            const selected = dateValue === rawValue;
            const isToday = dateValue === today;
            const unavailable = (typeof min === "string" && dateValue < min) || (typeof max === "string" && dateValue > max);
            return (
              <button
                key={dateValue}
                type="button"
                disabled={unavailable}
                className={cn(
                  "relative flex aspect-square items-center justify-center rounded-xl text-sm tabular-nums transition hover:bg-accent-soft focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-25",
                  selected && "bg-accent font-semibold text-white hover:bg-accent",
                  !selected && isToday && "font-semibold text-accent ring-1 ring-inset ring-accent/40",
                )}
                aria-label={`${viewYear}年${viewMonth}月${currentDay}日`}
                aria-pressed={selected}
                onClick={() => commit(dateValue)}
              >
                {currentDay}
              </button>
            );
          })}
        </Swap>
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
          {!required ? (
            <button type="button" aria-label="清除" className="grid size-10 place-items-center rounded-full text-slate-500 hover:bg-slate-100" onClick={() => commit("")}><Eraser size={18} aria-hidden="true" /></button>
          ) : <span />}
          <button type="button" aria-label="今天" className="grid size-10 place-items-center rounded-full text-accent hover:bg-accent-soft" onClick={() => commit(today)}><CalendarCheck size={19} aria-hidden="true" /></button>
        </div>
      </PickerPopover>
    </>
  );
}

export function MonthInput({
  className,
  value,
  defaultValue,
  disabled,
  min,
  max,
  onChange,
  name,
  id,
  required,
  form,
  ...props
}: PickerInputProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState(normalizePickerValue(defaultValue));
  const rawValue = value === undefined ? uncontrolledValue : normalizePickerValue(value);
  const [year, month] = rawValue.split("-");
  const currentMonth = taipeiMonthInputValue();
  const [viewYear, setViewYear] = useState(Number(year || currentMonth.slice(0, 4)));
  const [turn, setTurn] = useState<"left" | "right">("right");
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  useOnlyOwnTaps(anchorRef);
  const displayValue = year && month ? `${year}年${Number(month)}月` : "選擇月份";

  useEffect(() => {
    if (year) setViewYear(Number(year));
  }, [year]);

  const commit = (nextValue: string) => {
    if (value === undefined) setUncontrolledValue(nextValue);
    notifyPickerChange(onChange, nextValue);
    setOpen(false);
  };
  const changeYear = (offset: number) => {
    setTurn(offset < 0 ? "left" : "right");
    setViewYear((current) => current + offset);
  };

  return (
    <>
      <button
        ref={anchorRef}
        id={id}
        type="button"
        className={cn(
          "flex h-11 min-w-0 w-full max-w-full items-center rounded-xl border border-slate-200 bg-white px-3 text-left text-sm text-slate-800 outline-none transition hover:border-slate-300 focus:border-accent focus:ring-4 focus:ring-accent/10",
          disabled && "cursor-not-allowed opacity-50",
          className,
        )}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={props["aria-label"] || "選擇月份"}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={cn("min-w-0 flex-1 truncate", !rawValue && "text-slate-400")}>{displayValue}</span>
        <CalendarDays className="ml-3 shrink-0 text-slate-500" size={16} aria-hidden="true" />
      </button>
      <input type="hidden" name={name} value={rawValue} required={required} form={form} />
      <PickerPopover
        open={open}
        anchorRef={anchorRef}
        title="選擇月份"
        estimatedHeight={320}
        onClose={() => setOpen(false)}
      >
        <div className="flex items-center justify-between gap-2">
          <button type="button" className={pickerIconButton} aria-label="上一年" onClick={() => changeYear(-1)}>
            <ChevronLeft size={19} />
          </button>
          <label className="flex items-center gap-1 font-semibold"><input type="number" min="1" max="9999" aria-label="跳至年份" className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 tabular-nums" value={viewYear} onChange={(event) => { const year = Number(event.target.value); if (year >= 1 && year <= 9999) setViewYear(year); }} />年</label>
          <button type="button" className={pickerIconButton} aria-label="下一年" onClick={() => changeYear(1)}>
            <ChevronRight size={19} />
          </button>
        </div>
        <Swap id={viewYear} from={turn} className="mt-4 grid grid-cols-3 gap-2">
          {Array.from({ length: 12 }, (_, index) => {
            const current = index + 1;
            const monthValue = `${viewYear}-${String(current).padStart(2, "0")}`;
            const selected = monthValue === rawValue;
            const isCurrent = monthValue === currentMonth;
            const unavailable = (typeof min === "string" && monthValue < min) || (typeof max === "string" && monthValue > max);
            return (
              <button
                key={monthValue}
                type="button"
                disabled={unavailable}
                className={cn(
                  "rounded-xl px-2 py-3 text-sm font-medium transition hover:bg-accent-soft focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-25",
                  selected && "bg-accent text-white hover:bg-accent",
                  !selected && isCurrent && "text-accent ring-1 ring-inset ring-accent/40",
                )}
                aria-pressed={selected}
                aria-label={`${current}月`}
                onClick={() => commit(monthValue)}
              >
                {current}
              </button>
            );
          })}
        </Swap>
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
          {!required ? (
            <button type="button" aria-label="清除" className="grid size-10 place-items-center rounded-full text-slate-500 hover:bg-slate-100" onClick={() => commit("")}><Eraser size={18} aria-hidden="true" /></button>
          ) : <span />}
          <button type="button" aria-label="本月" className="grid size-10 place-items-center rounded-full text-accent hover:bg-accent-soft" onClick={() => commit(currentMonth)}><CalendarCheck size={19} aria-hidden="true" /></button>
        </div>
      </PickerPopover>
    </>
  );
}

export function Select({
  children,
  className,
  defaultValue,
  disabled,
  onChange,
  value,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const selectRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useOnlyOwnTaps(buttonRef);
  const [open, setOpen] = useState(false);
  const options = selectOptions(children);
  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(() => String(value ?? defaultValue ?? options[0]?.value ?? ""));
  const selectedValue = controlled ? String(value ?? "") : internalValue;
  const selectedOption = options.find((option) => option.value === selectedValue);

  useEffect(() => {
    if (controlled) setInternalValue(String(value ?? ""));
  }, [controlled, value]);

  useEffect(() => {
    if (!open) return;
    const closeWhenOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !buttonRef.current?.parentElement?.contains(event.target)) setOpen(false);
    };
    // First in line, so Escape closes only the list and not the dialog around it.
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    // pointerdown, not mousedown: an iPhone sends no mouse events for a tap on plain text or empty space.
    document.addEventListener("pointerdown", closeWhenOutside);
    document.addEventListener("keydown", closeWithEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeWhenOutside);
      document.removeEventListener("keydown", closeWithEscape, true);
    };
  }, [open]);

  const commit = (nextValue: string) => {
    const nextOption = options.find((option) => option.value === nextValue);
    if (disabled || nextOption?.disabled) return;
    if (!controlled) setInternalValue(nextValue);
    if (selectRef.current) selectRef.current.value = nextValue;
    if (onChange) {
      const event = { target: { value: nextValue }, currentTarget: { value: nextValue } } as ChangeEvent<HTMLSelectElement>;
      onChange(event);
    }
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div className={cn("relative min-w-0 w-full max-w-full", className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={typeof props["aria-label"] === "string" ? props["aria-label"] : undefined}
        className={cn(
          "relative z-10 flex h-11 min-w-0 w-full max-w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm text-slate-800 outline-none transition hover:border-slate-300 focus:border-accent focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selectedOption && "text-slate-400")}>
          {selectedOption?.label || <span aria-label="請選擇">—</span>}
        </span>
        <ChevronDown size={17} aria-hidden="true" className={cn("shrink-0 text-slate-500 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <Appear
          motion="drop"
          role="listbox"
          aria-label={typeof props["aria-label"] === "string" ? props["aria-label"] : "選項"}
          className="absolute right-0 top-full z-40 mt-2 max-h-64 w-[max(100%,7.5rem)] overflow-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
        >
          {options.map((option) => {
            const selected = option.value === selectedValue;
            return (
              <button
                key={option.key}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={option.disabled}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-40",
                  selected ? "bg-accent-soft font-semibold text-accent" : "text-slate-700 hover:bg-slate-50",
                )}
                onClick={() => commit(option.value)}
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {selected && <span aria-hidden="true" className="shrink-0 text-accent">✓</span>}
              </button>
            );
          })}
        </Appear>
      )}
      <select
        ref={selectRef}
        {...props}
        value={selectedValue}
        disabled={disabled}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        tabIndex={-1}
        // Saving with this one still empty: open it, instead of a browser message on a field nobody can see.
        onInvalid={(event) => {
          const fields = [...(event.currentTarget.form?.elements ?? [])] as HTMLSelectElement[];
          if (fields.find((field) => field.willValidate && !field.validity.valid) !== event.currentTarget) return;
          event.preventDefault();
          buttonRef.current?.scrollIntoView?.({ block: "center" });
          buttonRef.current?.focus();
          setOpen(true);
        }}
        onChange={(event) => {
          setInternalValue(event.currentTarget.value);
          onChange?.(event);
        }}
      >
        {children}
      </select>
    </div>
  );
}

type SelectOption = { key: string; value: string; label: ReactNode; disabled?: boolean };

function selectOptions(children: ReactNode): SelectOption[] {
  return Children.toArray(children).flatMap((child, index) => {
    if (!isValidElement(child)) return [];
    if (child.type === Fragment) return selectOptions((child.props as { children?: ReactNode }).children);
    if (child.type !== "option") return [];
    const option = child.props as { value?: string | number; children?: ReactNode; disabled?: boolean };
    const optionValue = option.value === undefined ? String(option.children ?? "") : String(option.value);
    return [{ key: child.key ? String(child.key) : `${optionValue}-${index}`, value: optionValue, label: option.children, disabled: option.disabled }];
  });
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block min-w-0 max-w-full space-y-1.5">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="sr-only">{hint}</span>}
    </label>
  );
}

export function FormStep({
  title,
  description,
  children,
}: {
  number: number;
  title: string;
  description?: string;
  children: ReactNode;
  tone?: "green" | "blue" | "purple";
}) {
  return (
    <section className="min-w-0 max-w-full">
      <p className="sr-only">{title}</p>
      {description && <p className="sr-only">{description}</p>}
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** Optional fields folded behind a "more" (⋯) icon; while folded, the ✓ that follows sits on the same line (index.css). The title is only read out by screen readers. */
export function FormOptions({ title = "其他設定", children }: { title?: string; children: ReactNode }) {
  return <details className="form-options group min-w-0 border-t border-slate-200 pt-3" onInvalidCapture={(event) => { event.currentTarget.open = true; }}>
    <summary aria-label={title} className="flex size-10 cursor-pointer list-none items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
      <span className="sr-only">{title}</span>
      <Ellipsis size={20} aria-hidden="true" className="transition group-open:rotate-90" />
    </summary>
    <div className="mt-3 space-y-3">{children}</div>
  </details>;
}

/** Save as a single ✓ icon; closing is the dialog's ✕, so there is no separate cancel button. */
export function FormActions({ pending = false, disabled = false, label }: {
  onCancel?: () => void; pending?: boolean; disabled?: boolean; label: string;
}) {
  return <div className="mobile-safe-actions sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-slate-100 bg-card px-4 py-3 sm:-mx-6 sm:px-6">
    <Button type="submit" icon={pending ? <Loader2 size={22} className="animate-spin" /> : <Check size={22} />} label={pending ? "儲存中…" : label} busy={pending} disabled={pending || disabled} className="size-12" />
  </div>;
}

type DialogProps = {
  open: boolean;
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  size?: "md" | "lg" | "xl";
  /** Keep the title for screen readers only (the content speaks for itself). */
  hideTitle?: boolean;
  /** A button beside the ✕, so it does not take a row of its own in the form. */
  action?: ReactNode;
};

/**
 * Lives directly in <body>: a page that is still sliding in would otherwise carry the dialog along
 * and keep it below the top bar. Mounted only while open, so both ends have their transition.
 */
export function Dialog({ open, ...props }: DialogProps) {
  return open ? createPortal(<DialogPanel {...props} />, document.body) : null;
}

function DialogPanel({ title, description, children, onClose, size = "md", hideTitle = false, action }: Omit<DialogProps, "open">) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Keep focus on a field that asked for it (autoFocus), e.g. the amount input.
    if (!dialogRef.current?.contains(document.activeElement)) dialogRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('[data-picker-popover="true"]')) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  const widths = { md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-5xl" };
  return (
    <Appear motion="sheet" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-0 backdrop-blur-sm sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn("motion-sheet flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-card shadow-2xl outline-none sm:h-auto sm:max-h-[92vh] sm:rounded-3xl", widths[size])}
      >
        <div className="mobile-dialog-header z-10 flex shrink-0 items-center gap-1 border-b border-slate-100 bg-card/95 px-4 py-2 backdrop-blur sm:px-6 sm:py-3">
          <div className="mr-auto min-w-0">
            <h2 id={titleId} className={hideTitle ? "sr-only" : "font-display text-xl font-semibold tracking-tight text-ink"}>{title}</h2>
            {description && <p id={descriptionId} className="sr-only">{description}</p>}
          </div>
          {action}
          <button
            onClick={onClose}
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="關閉"
          >
            <X size={20} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-0 sm:p-6">{children}</div>
      </div>
    </Appear>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-xl bg-slate-200/70", className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-32 flex-col items-center justify-center px-6 py-5 text-center">
      <div className="rounded-2xl bg-accent-soft p-3 text-accent">{icon}</div>
      <h3 className="sr-only">{title}</h3>
      {description && <p className="sr-only">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/**
 * Where page buttons go: the app's top bar (one slot for phones, one for desktop).
 * Pages without the app shell (tests, previews) have no slots and keep the buttons in the page.
 */
export const PageActionSlotsContext = createContext<{ mobile: HTMLElement | null; desktop: HTMLElement | null } | null>(null);

export function useMediaQuery(query: string) {
  const read = () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : null);
  const [matches, setMatches] = useState<boolean | null>(read);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener?.("change", update);
    return () => list.removeEventListener?.("change", update);
  }, [query]);
  return matches;
}

/**
 * Page title and buttons. Phones show the title large, like iPhone apps; on a computer the sidebar
 * already marks the page, so it is for screen readers only. The buttons move up into the top bar so no page starts with an empty row holding one lonely button (2026-12-19 feedback).
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const slots = useContext(PageActionSlotsContext);
  const desktop = useMediaQuery("(min-width: 1024px)");
  const target = slots && desktop !== null ? (desktop ? slots.desktop : slots.mobile) : null;
  return (
    <header className="lg:contents" data-eyebrow={eyebrow || undefined}>
      <h1 className="-mt-1.5 mb-3.5 ml-1 text-[32px] font-bold leading-tight tracking-tight text-ink lg:sr-only">{title}</h1>
      {description && <p className="sr-only">{description}</p>}
      {action && (target
        ? createPortal(<div className="page-actions flex items-center gap-1.5" data-page-actions="top-bar">{action}</div>, target)
        : <div className="mb-5 flex items-center justify-end gap-2" data-page-actions="inline">{action}</div>)}
    </header>
  );
}

/** An icon with a small + or − in its corner: "add an account", "buy a holding". Keeps + alone for the add-a-transaction button. */
export const APP_LOGO_LIGHT = "/finance-home-fg-icon-192.png";
export const APP_LOGO_DARK = "/finance-home-fg-icon-dark-192.png";

/**
 * The 財務居 "g" icon. Dark mode gets the black-background version (2026-12-19: the cream tile
 * looked out of place on the dark screens); the faint ring keeps the black tile's edge visible on dark cards.
 */
export function AppLogo({ className }: { className?: string }) {
  const dark = useDarkMode();
  return <img src={dark ? APP_LOGO_DARK : APP_LOGO_LIGHT} alt="財務居" data-app-logo={dark ? "dark" : "light"} className={cn("object-cover dark:ring-1 dark:ring-slate-200", className)} />;
}

export function MarkedIcon({ icon, mark }: { icon: ReactNode; mark: "plus" | "minus" }) {
  return (
    <span className="relative inline-grid place-items-center" aria-hidden="true">
      {icon}
      <span className="absolute -right-2 -top-1.5">{mark === "plus" ? <Plus size={11} strokeWidth={3.25} /> : <Minus size={11} strokeWidth={3.25} />}</span>
    </span>
  );
}

/**
 * Money is written the way Taiwanese bank accounts show it: the currency code, a space,
 * then the number with its sign, e.g. "USD 67,000.00". Taiwan dollars are "NT$12,345" / "−NT$1,280"
 * (since 2027-01-01: the code "TWD" stood 17 times on the overview).
 * `signed` adds "+" to positive amounts; only use it where colour does not already show the direction.
 */
export const money = (value: number, currency = "TWD", options: { signed?: boolean } = {}) => {
  const amount = value || 0;
  const code = (currency || "TWD").toUpperCase();
  let decimals = 0;
  if (code !== "TWD") {
    try {
      decimals = new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions().minimumFractionDigits ?? 2;
    } catch {
      decimals = 2;
    }
  }
  const digits = new Intl.NumberFormat("zh-TW", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(Math.abs(amount));
  const sign = amount < 0 ? "−" : options.signed && amount > 0 ? "+" : "";
  if (code === "TWD") return `${sign}NT$${digits}`;
  return `${code} ${sign}${digits}`;
};

export const number = (value: number, digits = 0) =>
  new Intl.NumberFormat("zh-TW", { maximumFractionDigits: digits }).format(value || 0);

export function Badge({
  children,
  tone = "slate",
}: {
  children: ReactNode;
  tone?: "slate" | "green" | "amber" | "red" | "blue";
}) {
  const tones = {
    slate: "bg-slate-100 text-slate-600",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
    blue: "bg-accent-soft text-accent",
  };
  return <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-medium", tones[tone])}>{children}</span>;
}
