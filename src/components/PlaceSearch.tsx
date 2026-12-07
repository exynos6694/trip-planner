import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Search, X, CornerDownLeft } from 'lucide-react';
import { useApp, useMaps, useUI, toast } from '../store';
import { searchPlaces, suggestPlaces, type Suggestion } from '../lib/places';
import { hasHangul } from '../lib/osm';
import { aiConfigured } from '../lib/ai';
import { debounce, clsx } from '../lib/utils';
import type { LatLng } from '../lib/geo';
import { Spinner } from './ui';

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

  const run = useMemo(
    () =>
      debounce(async (text: string) => {
        if (!text.trim()) return setItems([]);
        setLoading(true);
        try {
          setItems(await suggestPlaces(text, biasRef.current));
          setActive(-1);
        } catch (e) {
          console.warn(e);
          setItems([]);
        } finally {
          setLoading(false);
        }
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

  // 구글 지도를 쓰기로 했는데 아직 불러오는 중일 때만 잠깐 막는다
  const disabled = status === 'loading';
  const korean = !google && hasHangul(q);
  const ph = placeholder ?? (google ? '장소 검색해서 추가 (예: 이치란 라멘)' : '장소 검색 (예: 오사카성, 一蘭, Ichiran)');

  return (
    <div className={clsx('relative', className)} ref={boxRef}>
      <div className="relative">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          className="input rounded-2xl py-2.5 pl-10 pr-10 shadow-sm"
          placeholder={disabled ? '지도 불러오는 중…' : ph}
          disabled={disabled}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            run(e.target.value);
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
              if (active >= 0 && items[active]) pick(items[active]);
              else searchAll();
            } else if (e.key === 'Escape') setOpen(false);
          }}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center">
          {loading ? (
            <Spinner className="mr-1.5 text-slate-400" />
          ) : (
            q && (
              <button className="icon-btn h-7 w-7" onClick={() => (setQ(''), setItems([]))} aria-label="지우기">
                <X size={15} />
              </button>
            )
          )}
        </div>
      </div>
      {open && q.trim() && !disabled && (
        <div className="absolute z-40 mt-1.5 max-h-80 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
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
