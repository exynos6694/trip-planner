import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { toast, useMaps } from '../store';
import { autocomplete, destinationFromSuggestion, type Suggestion } from '../lib/google';
import { searchCity, type CityResult } from '../lib/external';
import { cityPhoto } from '../lib/osm';
import { debounce } from '../lib/utils';
import { gAllow, gCapped } from '../lib/gquota';
import type { Destination } from '../types';
import { Spinner } from './ui';

export type PickedDestination = Destination & { photoUrl?: string };

/** 무료 도시 검색 결과 → 목적지 (표지 사진은 위키백과에서) */
const fromCity = (c: CityResult) => ({
  main: c.name,
  secondary: c.detail,
  pick: async (): Promise<PickedDestination> => ({
    name: c.name,
    address: c.detail,
    lat: c.lat,
    lng: c.lng,
    countryCode: c.countryCode,
    photoUrl: await cityPhoto(c.name.replace(/\s*(시|부|현|도|군)$/, '')),
  }),
});

export default function DestinationInput({
  value,
  onPick,
  autoFocus,
}: {
  value?: Destination | null;
  onPick: (d: PickedDestination) => void;
  autoFocus?: boolean;
}) {
  const ready = useMaps((s) => s.status === 'ready');
  const [q, setQ] = useState(value?.name ?? '');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<{ main: string; secondary: string; pick: () => Promise<PickedDestination> }[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);

  const run = useMemo(
    () =>
      debounce(async (text: string) => {
        if (!text.trim()) {
          setItems([]);
          return;
        }
        setLoading(true);
        try {
          if (ready && !gCapped('details') && (await gAllow('autocomplete'))) {
            const s = await autocomplete(text);
            setItems(
              s.map((x: Suggestion) => ({
                main: x.main,
                secondary: x.secondary,
                pick: async () => {
                  if (!(await gAllow('details'))) {
                    const c = (await searchCity(x.main))[0];
                    if (!c) throw new Error('도시를 찾지 못했어요');
                    return fromCity(c).pick();
                  }
                  const d = await destinationFromSuggestion(x);
                  // 함께 쓰는 키에서는 구글 사진 대신 위키백과 사진
                  return d.photoUrl ? d : { ...d, photoUrl: await cityPhoto(d.name.replace(/\s*(시|부|현|도|군)$/, '')) };
                },
              })),
            );
          } else {
            const r = await searchCity(text);
            setItems(r.map(fromCity));
          }
        } catch (e) {
          console.warn(e);
          // 구글이 실패하면 무료 도시 검색으로
          const r = await searchCity(text).catch(() => [] as CityResult[]);
          setItems(r.map(fromCity));
        } finally {
          setLoading(false);
        }
      }, 250),
    [ready],
  );

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <div className="relative" ref={boxRef}>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          className="input pl-9"
          placeholder="도시나 지역 (예: 오사카, 파리, 제주)"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            run(e.target.value);
          }}
          onFocus={() => setOpen(true)}
        />
        {loading && <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />}
      </div>
      {open && items.length > 0 && (
        <div className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
          {items.map((it, i) => (
            <button
              key={i}
              type="button"
              className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
              onClick={async () => {
                setOpen(false);
                setLoading(true);
                try {
                  const d = await it.pick();
                  setQ(d.name);
                  onPick(d);
                } catch (e) {
                  toast((e as Error)?.message || '목적지를 불러오지 못했어요', 'error');
                } finally {
                  setLoading(false);
                }
              }}
            >
              <MapPin size={16} className="mt-0.5 shrink-0 text-slate-400" />
              <span>
                <span className="block text-sm font-semibold">{it.main}</span>
                <span className="block text-xs text-slate-500">{it.secondary}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {value && value.lat !== 0 && (
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
          <MapPin size={12} className="shrink-0" /> {value.name}
          {value.address ? ` · ${value.address}` : ''}
        </p>
      )}
    </div>
  );
}
