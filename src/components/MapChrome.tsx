import { useMemo } from 'react';
import { Download, LocateFixed, Maximize2, X } from 'lucide-react';
import type { Place, Trip } from '../types';
import { toast, useUI } from '../store';
import { useBackClose } from '../hooks/useBackClose';
import { useIsDesktop } from '../hooks/useMedia';
import { decodePolyline, type LatLng } from '../lib/geo';
import { getLeg } from '../lib/schedule';
import { useOfflineMap } from '../lib/offlineMap';
import { dayColor, clsx } from '../lib/utils';
import { CategoryIcon } from './ui';
import PlaceCard from './PlaceCard';
import PlaceSearch from './PlaceSearch';

export interface Segment {
  path: LatLng[];
  color: string;
  dashed: boolean;
  opacity: number;
}

/** 지도 엔진(구글/무료)과 상관없이 쓰는 데이터 */
export function useMapModel(trip: Trip) {
  const { selectedDay, selectedPlaceId, preview } = useUI();

  const visibleDays = useMemo(
    () => trip.days.map((d, i) => ({ d, i })).filter(({ i }) => selectedDay == null || selectedDay === i),
    [trip.days, selectedDay],
  );

  const segments = useMemo<Segment[]>(() => {
    const segs: Segment[] = [];
    visibleDays.forEach(({ d, i }) => {
      d.places.forEach((p, k) => {
        const n = d.places[k + 1];
        if (!n) return;
        const { leg, cached } = getLeg(trip, p, n);
        const real = cached && (leg.source === 'google' || leg.source === 'osrm');
        const path = real && leg.path ? decodePolyline(leg.path) : [p, n];
        segs.push({ path, color: dayColor(i), dashed: !real, opacity: 0.85 });
      });
    });
    return segs;
  }, [visibleDays, trip]);

  const fitPoints = useMemo(() => {
    const pts = visibleDays.flatMap(({ d }) => d.places.map((p) => ({ lat: p.lat, lng: p.lng })));
    return pts.length ? pts : [trip.destination];
  }, [visibleDays, trip.destination]);

  const selected: Place | null = useMemo(() => {
    if (preview) return preview;
    if (!selectedPlaceId) return null;
    for (const d of trip.days) {
      const p = d.places.find((x) => x.id === selectedPlaceId);
      if (p) return p;
    }
    return trip.wishlist.find((x) => x.id === selectedPlaceId) ?? null;
  }, [preview, selectedPlaceId, trip]);

  // 보는 날을 바꿀 때만 화면을 다시 맞춘다. 장소가 늘거나 줄 때마다 맞추면 친구가 고칠 때 내 지도가 튄다
  const fitKey = `${trip.id}|${selectedDay}`;
  return { visibleDays, segments, fitPoints, selected, fitKey };
}

export const locateMe = () => {
  if (!navigator.geolocation) return toast('이 기기는 위치를 지원하지 않아요', 'error');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      useUI.getState().set({ myLocation: p });
      useUI.getState().focusOn(p.lat, p.lng, 15);
    },
    (err) => toast(err.code === 1 ? '위치 권한이 거부됐어요' : '현재 위치를 가져오지 못했어요 (HTTPS 필요)', 'error'),
    { enableHighAccuracy: true, timeout: 10000 },
  );
};

const ctrlBtn =
  'grid h-10 w-10 place-items-center rounded-xl bg-white text-slate-700 shadow-md hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200';

/** 지도 위에 올라가는 검색창·일차 필터·버튼·장소 카드 */
export default function MapChrome({ trip, selected, notice }: { trip: Trip; selected: Place | null; notice?: React.ReactNode }) {
  const { selectedDay, preview, nearby, nearbyLabel, set } = useUI();
  const offlineSaved = useOfflineMap((s) => !!s.meta[trip.id]);
  const isDesktop = useIsDesktop();
  // 휴대폰: 뒤로가기는 장소 카드와 검색 결과부터 닫는다
  useBackClose(!isDesktop && (!!selected || nearby.length > 0), () => set({ preview: null, selectedPlaceId: null, nearby: [] }));

  return (
    <>
      {/* 상단: 검색 + 날짜 필터 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 space-y-2 p-3">
        <PlaceSearch className="pointer-events-auto max-w-md" bias={trip.destination} nearName={trip.destination.name} />
        <div className="no-scrollbar pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto">
          <button className={clsx('chip shrink-0 shadow-sm', selectedDay == null && 'chip-on')} onClick={() => set({ selectedDay: null })}>
            전체
          </button>
          {trip.days.map((d, i) => (
            <button
              key={d.id}
              className={clsx('chip shrink-0 shadow-sm', selectedDay === i && 'chip-on')}
              style={selectedDay === i ? { background: dayColor(i), borderColor: dayColor(i) } : undefined}
              onClick={() => set({ selectedDay: i })}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: selectedDay === i ? '#fff' : dayColor(i) }} />
              {i + 1}일차
            </button>
          ))}
        </div>
        {notice && <div className="pointer-events-auto max-w-md">{notice}</div>}
      </div>

      {/* 오른쪽 컨트롤 */}
      <div className="absolute right-3 top-[116px] z-20 flex flex-col gap-2">
        <button className={ctrlBtn} onClick={locateMe} title="내 위치" aria-label="내 위치">
          <LocateFixed size={18} />
        </button>
        <button className={ctrlBtn} onClick={() => useUI.getState().requestFit()} title="전체 보기" aria-label="전체 보기">
          <Maximize2 size={17} />
        </button>
        <button className={clsx(ctrlBtn, 'relative')} onClick={() => useOfflineMap.setState({ open: true })} title="오프라인 지도" aria-label="오프라인 지도">
          <Download size={17} />
          {offlineSaved && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-500" />}
        </button>
      </div>

      {/* 하단: 선택 장소 / 검색·주변 결과 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 space-y-2 p-3">
        {nearby.length > 0 && (
          <div className="card anim-up pointer-events-auto p-2 shadow-lg">
            <div className="mb-1.5 flex items-center px-1">
              <p className="flex-1 text-sm font-bold">
                {nearbyLabel} <span className="text-slate-400">{nearby.length}</span>
              </p>
              <button className="icon-btn h-7 w-7" onClick={() => set({ nearby: [], preview: null })} aria-label="결과 닫기">
                <X size={15} />
              </button>
            </div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              {nearby.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    set({ preview: p });
                    useUI.getState().focusOn(p.lat, p.lng);
                  }}
                  className={clsx(
                    'w-36 shrink-0 overflow-hidden rounded-xl border text-left transition',
                    preview?.id === p.id ? 'border-slate-900 dark:border-slate-200' : 'border-slate-200 dark:border-slate-700',
                  )}
                >
                  {p.photoUrl ? (
                    <img src={p.photoUrl} alt="" className="h-16 w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="grid h-16 place-items-center border-b border-slate-200 text-slate-400 dark:border-slate-700">
                      <CategoryIcon category={p.category} size={20} />
                    </div>
                  )}
                  <div className="p-1.5">
                    <p className="truncate text-xs font-semibold">{p.name}</p>
                    <p className="truncate text-[11px] text-slate-400">
                      {p.rating ? <span className="text-amber-600">★ {p.rating.toFixed(1)}</span> : p.address || ' '}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        {selected && (
          <div className="pointer-events-auto max-w-md">
            <PlaceCard trip={trip} place={selected} onClose={() => set({ preview: null, selectedPlaceId: null })} compact={nearby.length > 0} />
          </div>
        )}
      </div>
    </>
  );
}
