import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, CornerDownLeft, Link2, MapPin, Search, X } from 'lucide-react';
import { useApp, useMaps, useUI, toast } from '../store';
import { searchPlaces, suggestPlaces, type Suggestion } from '../lib/places';
import { hasHangul } from '../lib/osm';
import { findMapsLinks } from '../lib/gmapsLink';
import { showLinks } from '../lib/placeLink';
import { aiConfigured } from '../lib/ai';
import { debounce, clsx } from '../lib/utils';
import type { LatLng } from '../lib/geo';
import { Spinner } from './ui';

const panel =
  'absolute z-40 mt-1.5 max-h-80 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900';
const row = 'flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800';

/** 장소 검색창. 구글 지도 링크를 붙여 넣으면 검색 대신 그 장소를 바로 연다 */
export default function PlaceSearch({
  bias,
  nearName,
  onPicked,
  className,
  placeholder,
}: {
  bias: LatLng;
  /** 목적지 이름 (AI 검색어 변환에 씀) */
  nearName?: string;
  onPicked?: () => void;
  className?: string;
  placeholder?: string;
}) {
  const status = useMaps((s) => s.status);
  const hasAI = useApp((s) => aiConfigured(s.settings));
  const google = status === 'ready';
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const biasRef = useRef(bias);
  biasRef.current = bias;
  /** 링크를 여는 중이거나 못 열었을 때 입력칸 아래에 보여줄 말 */
  const [note, setNote] = useState<{ busy?: boolean; text: string } | null>(null);
  const linkJob = useRef(0);

  // 늦게 온 예전 검색어의 후보가 새 후보를 덮지 않게, 지금 입력칸과 같은 글의 결과만 쓴다
  const now = useRef(q);
  now.current = q.trim();
  const run = useMemo(
    () =>
      debounce(async (v: string) => {
        const text = v.trim();
        if (text !== now.current) return;
        let list: Suggestion[] = [];
        if (text) {
          setLoading(true);
          list = await suggestPlaces(text, biasRef.current).catch((e) => (console.warn(e), []));
          if (text !== now.current) return;
        }
        setItems(list);
        setActive(-1);
        setLoading(false);
      }, 220),
    [],
  );

  useEffect(() => {
    const h = (e: MouseEvent | TouchEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('touchstart', h);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('touchstart', h);
    };
  }, []);

  const pick = async (s: Suggestion) => {
    setOpen(false);
    setLoading(true);
    try {
      const p = await s.pick();
      useUI.getState().set({ preview: p, selectedPlaceId: null, nearby: [] });
      useUI.getState().focusOn(p.lat, p.lng, 16);
      setQ('');
      setItems([]);
      onPicked?.();
    } catch (e) {
      toast(`장소 정보를 가져오지 못했어요: ${(e as Error).message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const searchAll = async () => {
    if (!q.trim()) return;
    setOpen(false);
    setLoading(true);
    try {
      const { places: res, via } = await searchPlaces(q, biasRef.current, 15, nearName);
      useUI.getState().set({ nearby: res, nearbyLabel: via ? `'${q}' → '${via}' 검색 결과` : `'${q}' 검색 결과`, preview: null, selectedPlaceId: null });
      if (res.length === 1) {
        useUI.getState().set({ preview: res[0] });
        useUI.getState().focusOn(res[0].lat, res[0].lng, 16);
      }
      if (!res.length)
        toast(
          google || hasAI ? '검색 결과가 없어요' : '결과가 없어요. 현지어·영어 이름으로 찾아보거나, 설정에서 AI 키를 넣으면 한국어도 자동으로 바꿔 찾아요',
        );
      onPicked?.();
    } catch (e) {
      toast(`검색 실패: ${(e as Error).message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const openLinks = async (text: string) => {
    const mine = ++linkJob.current;
    const stale = () => mine !== linkJob.current;
    const n = findMapsLinks(text).length;
    setItems([]);
    setOpen(true);
    setLoading(true);
    setNote({ busy: true, text: n > 1 ? `구글 지도 링크 ${n}개를 여는 중…` : '구글 지도 링크를 여는 중…' });
    try {
      await showLinks(text, biasRef.current, nearName, stale);
      if (stale()) return;
      setNote(null);
      setQ('');
      setOpen(false);
      onPicked?.();
    } catch (e) {
      if (!stale()) setNote({ text: (e as Error).message });
    } finally {
      if (!stale()) setLoading(false);
    }
  };

  const change = (v: string) => {
    const pasted = v.length - q.length > 10;
    if (note?.busy) setLoading(false);
    linkJob.current++; // 열고 있던 링크는 그만둔다
    setNote(null);
    setQ(v);
    setOpen(true);
    if (!findMapsLinks(v, 1).length) return run(v);
    setItems([]);
    // 휴대폰 키보드의 붙여넣기는 paste 이벤트 없이 글자가 한꺼번에 들어오기도 한다
    if (pasted) void openLinks(v);
  };

  const paste = async () => {
    const text = await navigator.clipboard?.readText().catch(() => null);
    if (text == null) return setNote({ text: '위 입력칸을 길게 눌러 붙여 넣어 주세요.' });
    if (findMapsLinks(text, 1).length) {
      setQ(text.replace(/\s+/g, ' ').trim());
      return openLinks(text);
    }
    setNote({ text: text.trim() ? '복사한 내용에 구글 지도 링크가 없어요. 구글 지도에서 장소를 열고 공유 → 링크 복사를 눌러 주세요.' : '복사해 둔 내용이 없어요.' });
  };

  // 구글 지도를 쓰기로 했는데 아직 불러오는 중일 때만 잠깐 막는다
  const disabled = status === 'loading';
  const korean = !google && hasHangul(q);
  const isLink = findMapsLinks(q, 1).length > 0;
  const otherLink = !isLink && /https?:\/\//i.test(q);
  const ph = placeholder ?? '장소 이름이나 구글 지도 링크';

  return (
    <div className={clsx('relative', className)} ref={boxRef}>
      <div className="relative">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          className="input rounded-2xl py-2.5 pl-10 pr-10 shadow-sm"
          placeholder={disabled ? '지도 불러오는 중…' : ph}
          disabled={disabled}
          value={q}
          onChange={(e) => change(e.target.value)}
          onPaste={(e) => {
            // 입력칸은 줄바꿈을 지워 이름과 링크가 붙어 버리므로 원래 글을 직접 읽는다
            const text = e.clipboardData.getData('text');
            if (!findMapsLinks(text, 1).length) return;
            e.preventDefault();
            setQ(text.replace(/\s+/g, ' ').trim());
            void openLinks(text);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(items.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(-1, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (isLink) void openLinks(q);
              else if (active >= 0 && items[active]) pick(items[active]);
              else if (!otherLink) searchAll();
            } else if (e.key === 'Escape') setOpen(false);
          }}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center">
          {loading ? (
            <Spinner className="mr-1.5 text-slate-400" />
          ) : (
            q && (
              <button className="icon-btn h-7 w-7" onClick={() => (change(''), setItems([]))} aria-label="지우기">
                <X size={15} />
              </button>
            )
          )}
        </div>
      </div>
      {open && !disabled && (!q.trim() || isLink || otherLink || note) && (
        <div className={clsx(panel, 'text-sm')} role="status">
          {note ? (
            <p className="flex items-start gap-2.5 px-3.5 py-2.5 leading-snug">
              {note.busy ? <Spinner size={16} className="mt-0.5 shrink-0 text-slate-400" /> : <Link2 size={16} className="mt-0.5 shrink-0 text-slate-400" />}
              {note.text}
            </p>
          ) : otherLink ? (
            <p className="flex items-start gap-2.5 px-3.5 py-2.5 leading-snug">
              <Link2 size={16} className="mt-0.5 shrink-0 text-slate-400" /> 구글 지도 링크만 읽을 수 있어요. 다른 사이트의 장소는 이름으로 검색해 주세요.
            </p>
          ) : isLink ? (
            <button className={row} onClick={() => openLinks(q)}>
              <Link2 size={16} className="shrink-0 text-slate-400" /> <b className="font-semibold">이 링크의 장소 가져오기</b>
            </button>
          ) : (
            <button className={row} onClick={paste}>
              <ClipboardPaste size={16} className="shrink-0 text-slate-400" />
              <span className="min-w-0">
                <b className="block font-semibold">복사한 구글 지도 링크 붙여넣기</b>
                <span className="block text-xs text-slate-500">구글 지도에서 장소를 열고 공유 → 링크 복사</span>
              </span>
            </button>
          )}
        </div>
      )}
      {open && q.trim() && !disabled && !isLink && !otherLink && !note && (
        <div className={panel}>
          {items.map((s, i) => (
            <button
              key={s.key}
              className={clsx(
                'flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800',
                i === active && 'bg-slate-50 dark:bg-slate-800',
              )}
              onClick={() => pick(s)}
            >
              <MapPin size={16} className="mt-0.5 shrink-0 text-slate-400" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{s.main}</span>
                <span className="block truncate text-xs text-slate-500">{s.secondary}</span>
              </span>
            </button>
          ))}
          <button
            className="flex w-full items-center gap-2.5 border-t border-slate-100 px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            onClick={searchAll}
          >
            <CornerDownLeft size={15} /> '{q}' {korean ? '검색 (Enter)' : '결과 전부 지도에 보기'}
          </button>
          {korean && (
            <p className="flex items-start gap-1.5 px-3.5 pb-2 text-[11px] leading-snug text-slate-400">
              {hasAI
                ? '한국어는 엔터로 검색해요. 지도에 없으면 AI가 현지어로 바꿔 다시 찾아요.'
                : '한국어는 엔터로 검색해요. 현지어(一蘭)나 영어(Ichiran)로 치면 바로 후보가 떠요.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
