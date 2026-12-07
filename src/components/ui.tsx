import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Info,
  Footprints,
  TramFront,
  Car,
  Bike,
  Landmark,
  UtensilsCrossed,
  Coffee,
  ShoppingBag,
  BedDouble,
  FerrisWheel,
  TrainFront,
  MapPin,
  Plane,
  Bus,
  Ticket,
  StickyNote,
  type LucideIcon,
} from 'lucide-react';
import { useToast } from '../store';
import { clsx } from '../lib/utils';
import type { PlaceCategory, ReservationKind, TravelMode } from '../types';

const MODE_ICON: Record<TravelMode, LucideIcon> = { WALK: Footprints, TRANSIT: TramFront, DRIVE: Car, BICYCLE: Bike };
const CATEGORY_ICON: Record<PlaceCategory, LucideIcon> = {
  sight: Landmark,
  food: UtensilsCrossed,
  cafe: Coffee,
  shopping: ShoppingBag,
  hotel: BedDouble,
  activity: FerrisWheel,
  transport: TrainFront,
  etc: MapPin,
};

const RESERVATION_ICON: Record<ReservationKind, LucideIcon> = {
  flight: Plane,
  hotel: BedDouble,
  train: TrainFront,
  bus: Bus,
  car: Car,
  tour: Ticket,
  restaurant: UtensilsCrossed,
  etc: StickyNote,
};

/** 예약 종류 아이콘 */
export function ReservationIcon({ kind, size = 16, className }: { kind: ReservationKind; size?: number; className?: string }) {
  const I = RESERVATION_ICON[kind] ?? StickyNote;
  return <I size={size} strokeWidth={1.7} className={className} />;
}

/** 이동수단 아이콘 (이모지 대신 선 아이콘) */
export function ModeIcon({ mode, size = 13, className }: { mode: TravelMode; size?: number; className?: string }) {
  const I = MODE_ICON[mode];
  return <I size={size} strokeWidth={1.8} className={className} />;
}

/** 장소 분류 아이콘 */
export function CategoryIcon({ category, size = 13, className }: { category: PlaceCategory; size?: number; className?: string }) {
  const I = CATEGORY_ICON[category] ?? MapPin;
  return <I size={size} strokeWidth={1.8} className={className} />;
}

/** 데스크톱: 가운데 대화상자 / 모바일: 아래에서 올라오는 시트 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <div className="anim-fade absolute inset-0 bg-slate-950/45" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={clsx(
          'anim-up relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
        )}
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="mx-auto h-1 w-10 rounded-full bg-slate-200 sm:hidden dark:bg-slate-700 absolute left-1/2 top-1.5 -translate-x-1/2" />
          <h2 className="display flex-1 text-[17px]">{title}</h2>
          <button className="icon-btn -mr-2" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="safe-bottom flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={clsx('animate-spin', className)} />;
}

export function Toasts() {
  const items = useToast((s) => s.items);
  const remove = useToast((s) => s.remove);
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[200] flex flex-col items-center gap-2 px-3">
      {items.map((t) => (
        <div
          key={t.id}
          className={clsx(
            'anim-up pointer-events-auto flex max-w-md items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg',
            t.kind === 'error'
              ? 'bg-rose-600 text-white'
              : t.kind === 'success'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900',
          )}
        >
          {t.kind === 'error' ? <AlertCircle size={16} /> : t.kind === 'success' ? <CheckCircle2 size={16} className="text-emerald-400 dark:text-emerald-600" /> : <Info size={16} />}
          <span className="flex-1">{t.text}</span>
          {t.action && (
            <button
              className="ml-1 rounded-md px-2 py-0.5 font-bold text-brand-300 underline-offset-2 hover:underline dark:text-brand-700"
              onClick={() => {
                t.action!.run();
                remove(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** 간단한 드롭다운 메뉴 */
export function Menu({
  trigger,
  items,
  align = 'right',
}: {
  trigger: ReactNode;
  items: ({ label: ReactNode; icon?: ReactNode; onClick: () => void; danger?: boolean; hidden?: boolean } | 'sep')[];
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent | TouchEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('touchstart', h);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('touchstart', h);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <div
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {trigger}
      </div>
      {open && (
        <div
          className={clsx(
            'anim-fade absolute z-50 mt-1 min-w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((it, i) =>
            it === 'sep' ? (
              <div key={i} className="my-1 h-px bg-slate-200 dark:bg-slate-800" />
            ) : it.hidden ? null : (
              <button
                key={i}
                className={clsx(
                  'flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800',
                  it.danger ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200',
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  it.onClick();
                }}
              >
                {it.icon && <span className="text-slate-400">{it.icon}</span>}
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function Empty({ icon, title, desc, action }: { icon?: ReactNode; title: string; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 text-slate-400 dark:text-slate-500">{icon}</div>}
      <p className="display text-[17px] text-slate-800 dark:text-slate-100">{title}</p>
      {desc && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{desc}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** 숫자 입력 (빈 값 허용) */
export function NumberInput({
  value,
  onChange,
  className,
  placeholder,
  step,
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  className?: string;
  placeholder?: string;
  step?: number;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    if (Number(text.replace(/,/g, '')) !== value) setText(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={clsx('input', className)}
      inputMode="decimal"
      placeholder={placeholder}
      step={step}
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,-]/g, '');
        setText(t);
        const n = Number(t.replace(/,/g, ''));
        onChange(t === '' || !Number.isFinite(n) ? undefined : n);
      }}
    />
  );
}

/* ---------- 아주 작은 마크다운 렌더러 (XSS 안전) ---------- */

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const inline = (s: string) =>
  escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');

export const renderMarkdown = (md: string) => {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let table: string[][] | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const closeTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    out.push(
      `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`,
    );
    table = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      (table ??= []).push(cells);
      continue;
    }
    closeTable();
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) {
      closeList();
      out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) {
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if (!line.trim()) {
      closeList();
    } else if (/^-{3,}$/.test(line.trim())) {
      closeList();
      out.push('<hr class="my-2 border-slate-200 dark:border-slate-700"/>');
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  closeTable();
  return out.join('');
};

export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={clsx('md', className)} dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />;
}
