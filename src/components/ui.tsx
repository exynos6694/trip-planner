import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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
import { useBackClose } from '../hooks/useBackClose';
import { useDraft } from '../hooks/useDraft';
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

/** 열려 있는 대화상자들 (맨 뒤가 맨 위). Escape는 맨 위 것만 받는다 */
const openModals: object[] = [];
const lockScroll = (on: boolean) => {
  document.body.style.overflow = on ? 'hidden' : '';
};

/** 데스크톱: 가운데 대화상자 / 모바일: 아래에서 올라오는 시트 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  confirmClose,
  ownBack,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** 쓰던 내용이 있을 때의 확인 문구. 바깥을 누르거나 뒤로가기·Esc로 닫힐 때만 묻는다 (X·취소는 바로 닫힘) */
  confirmClose?: string | false;
  /** 뒤로가기를 따로 다루지 않는다 (주소로 열리는 창, 닫을 수 없는 창) */
  ownBack?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const softClose = () => {
    if (!confirmClose || confirm(confirmClose)) onClose();
  };
  const onEsc = useRef(softClose);
  useEffect(() => {
    onEsc.current = softClose;
  });
  useBackClose(open && !ownBack, softClose);

  useEffect(() => {
    if (!open) return;
    const me = {};
    openModals.push(me);
    lockScroll(true);
    // 뒤 화면에 남은 입력칸에서 빠져나온다 (휴대폰 자판이 창을 가리지 않고, 쓰던 메모도 이때 저장된다)
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && openModals[openModals.length - 1] === me) onEsc.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      openModals.splice(openModals.indexOf(me), 1);
      if (!openModals.length) lockScroll(false);
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="no-print fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <div className="anim-fade absolute inset-0 bg-slate-950/45" onClick={softClose} />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={clsx(
          'anim-up relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl outline-none sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900',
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
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 dark:border-slate-800 dark:bg-slate-950/40">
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
    <div className="no-print pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-[200] flex flex-col items-center gap-2 px-3" role="status">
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

type MenuItem = { label: ReactNode; icon?: ReactNode; onClick: () => void; danger?: boolean; hidden?: boolean } | 'sep';

const MENU_W = 184;

/** 누른 버튼 자리에 맞춘 메뉴 위치. 아래에 자리가 없으면 위로 연다 */
const menuPlace = (r: DOMRect, align: 'left' | 'right', items: MenuItem[]): CSSProperties => {
  const need = items.reduce((h, it) => h + (it === 'sep' ? 9 : it.hidden ? 0 : 36), 10);
  const below = window.innerHeight - r.bottom - 12;
  const above = r.top - 12;
  const up = need > below && above > below;
  const side =
    align === 'right'
      ? { right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - MENU_W - 8)) }
      : { left: Math.max(8, Math.min(r.left, window.innerWidth - MENU_W - 8)) };
  return { ...side, ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }), maxHeight: up ? above : below };
};

/** 간단한 드롭다운 메뉴. 카드 모서리에 잘리지 않게 화면 맨 위에 띄운다 */
export function Menu({ trigger, items, align = 'right' }: { trigger: ReactNode; items: MenuItem[]; align?: 'left' | 'right' }) {
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const open = place !== null;
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = () => setPlace(null);
  useBackClose(open, close);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const n = e.target as Node;
      if (!ref.current?.contains(n) && !list.current?.contains(n)) setPlace(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPlace(null);
    const hide = () => setPlace(null);
    document.addEventListener('mousedown', outside);
    document.addEventListener('touchstart', outside);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('touchstart', outside);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', hide);
    };
  }, [open]);
  return (
    <div ref={ref} onKeyDown={(e) => e.stopPropagation()}>
      <div
        onClick={(e) => {
          e.stopPropagation();
          setPlace(open ? null : menuPlace(e.currentTarget.getBoundingClientRect(), align, items));
        }}
      >
        {trigger}
      </div>
      {open &&
        createPortal(
          <div
            ref={list}
            role="menu"
            style={place}
            className="no-print anim-fade scroll-thin fixed z-[120] min-w-46 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((it, i) =>
              it === 'sep' ? (
                <div key={i} className="my-1 h-px bg-slate-200 dark:bg-slate-800" />
              ) : it.hidden ? null : (
                <button
                  key={i}
                  role="menuitem"
                  className={clsx(
                    'flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800',
                    it.danger ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200',
                  )}
                  onClick={() => {
                    close();
                    it.onClick();
                  }}
                >
                  {it.icon && <span className="text-slate-400">{it.icon}</span>}
                  {it.label}
                </button>
              ),
            )}
          </div>,
          document.body,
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

interface CommitProps {
  value: string | undefined;
  /** 다 쓰고 칸을 벗어났을 때, 내가 고친 게 있을 때만 불린다. base는 쓰기 시작할 때의 글 */
  onCommit: (next: string, base: string) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** 저장할 게 있든 없든 칸을 벗어나면 불린다 (그때 칸에 있던 글과 함께) */
  onDone?: (text: string) => void;
}

/** 칸을 벗어나면 저장되는 한 줄 입력. 쓰지 않는 동안에는 다른 사람이 고친 값을 따라간다 */
export function CommitInput({ value, onCommit, onDone, className, ...rest }: CommitProps) {
  const d = useDraft(value ?? '', onCommit);
  return (
    <input
      {...rest}
      className={clsx('input', className)}
      value={d.text}
      onChange={(e) => d.edit(e.target.value)}
      onBlur={(e) => {
        const text = e.target.value;
        d.flush();
        onDone?.(text);
      }}
      onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
    />
  );
}

/** 칸을 벗어나면 저장되는 여러 줄 입력 */
export function CommitTextarea({ value, onCommit, onDone, className, ...rest }: CommitProps) {
  const d = useDraft(value ?? '', onCommit);
  return (
    <textarea
      {...rest}
      className={clsx('input', className)}
      value={d.text}
      onChange={(e) => d.edit(e.target.value)}
      onBlur={(e) => {
        const text = e.target.value;
        d.flush();
        onDone?.(text);
      }}
    />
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
