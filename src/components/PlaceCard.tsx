import { useEffect, useState } from 'react';
import { X, Star, Plus, Heart, ExternalLink, Navigation, Phone, Globe, Clock, Trash2 } from 'lucide-react';
import { By } from './SharedUI';
import type { Place, Trip } from '../types';
import { useUI, toast } from '../store';
import { addPlace, defaultDayIndex, fillDetails, removePlace } from '../lib/actions';
import { NEARBY_PRESETS, nearbyPlaces } from '../lib/places';
import { enrichPlace } from '../lib/osm';
import { findPlace, findSame } from '../lib/trip';
import { addDays, CATEGORY_META, fmtDate, gmapsDirUrl, gmapsPlaceUrl, isJapan, parseDate, clsx } from '../lib/utils';
import TabelogButton from './TabelogButton';
import NaverBlogButton from './NaverBlogButton';
import { Spinner, CategoryIcon } from './ui';

export const todayHours = (p: Place, date?: string) => {
  if (!p.hours?.length) return null;
  const wd = (date ? parseDate(date) : new Date()).getDay();
  return p.hours[(wd + 6) % 7] ?? null;
};

export function NearbyChips({ center, onDone }: { center: { lat: number; lng: number }; onDone?: () => void }) {
  const [loading, setLoading] = useState<string | null>(null);
  return (
    <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
      {NEARBY_PRESETS.map((p) => (
        <button
          key={p.label}
          className="chip shrink-0 px-2.5 py-1 text-xs"
          disabled={!!loading}
          onClick={async () => {
            setLoading(p.label);
            try {
              const res = await nearbyPlaces(center, p);
              useUI.getState().set({ nearby: res, nearbyLabel: `주변 ${p.label}`, preview: null, selectedPlaceId: null });
              if (!res.length) toast(`근처에 ${p.label} 결과가 없어요`);
              onDone?.();
            } catch (e) {
              toast(`주변 검색 실패: ${(e as Error).message}`, 'error');
            } finally {
              setLoading(null);
            }
          }}
        >
          {loading === p.label && <Spinner size={12} />} {p.label}
        </button>
      ))}
    </div>
  );
}

export default function PlaceCard({
  trip,
  place,
  onClose,
  compact,
}: {
  trip: Trip;
  place: Place;
  onClose: () => void;
  compact?: boolean;
}) {
  const found = findPlace(trip, place.id);
  const isPreview = !found;
  /** 새로 찾은 곳이 이미 일정이나 찜에 있으면 알려 준다 (넷이 같이 짜면 겹치기 쉽다) */
  const same = isPreview ? findSame(trip, place) : null;
  const [day, setDay] = useState(() => defaultDayIndex(trip));
  const [imgOk, setImgOk] = useState(true);
  const date = found && found.dayIndex >= 0 ? addDays(trip.startDate, found.dayIndex) : undefined;
  const hoursToday = todayHours(place, date);
  const cat = CATEGORY_META[place.category];
  const [loadingInfo, setLoadingInfo] = useState(false);

  // 무료 지도: 미리보기 장소의 영업시간·전화·사진을 그때 불러온다
  useEffect(() => {
    if (!isPreview || !place.osmId) return;
    let alive = true;
    setLoadingInfo(true);
    void enrichPlace(place).then((full) => {
      setLoadingInfo(false);
      if (!alive) return;
      const ui = useUI.getState();
      if (ui.preview?.id === place.id) ui.set({ preview: { ...full, id: place.id } });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.id, place.osmId, isPreview]);

  // 일본 식당·카페는 타베로그 별점·리뷰를 바로 볼 수 있게
  const showTabelog = (place.category === 'food' || place.category === 'cafe') && isJapan(trip.destination.countryCode, place.address);

  const prev = found && found.dayIndex >= 0 && found.index > 0 ? found.container[found.index - 1] : null;
  const dirUrl = gmapsDirUrl(prev ? [prev, place] : [place], prev?.modeToNext ?? trip.defaultMode);

  const add = (d: number) => {
    const added = addPlace(trip.id, place, d);
    fillDetails(trip.id, added);
    useUI.getState().set({ preview: null, selectedPlaceId: added.id, selectedDay: d >= 0 ? d : useUI.getState().selectedDay });
    onClose();
  };

  return (
    <div className="card anim-up overflow-hidden shadow-xl">
      <div className="flex gap-3 p-3">
        {place.photoUrl && imgOk ? (
          <img
            src={place.photoUrl}
            alt=""
            className={clsx('shrink-0 rounded-xl object-cover', compact ? 'h-16 w-16' : 'h-20 w-20')}
            onError={() => setImgOk(false)}
          />
        ) : (
          <div className={clsx('grid shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-500 dark:border-slate-700', compact ? 'h-16 w-16' : 'h-20 w-20')}>
            <CategoryIcon category={place.category} size={24} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1">
            <p className="display flex-1 text-[17px] leading-snug">{place.name}</p>
            <button className="icon-btn -mr-1 -mt-1 h-7 w-7" onClick={onClose} aria-label="닫기">
              <X size={16} />
            </button>
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <CategoryIcon category={place.category} size={12} /> {cat.label}
            </span>
            <By name={place.by} />
            {place.rating != null && (
              <span className="flex items-center gap-0.5 text-amber-600">
                <Star size={12} fill="currentColor" /> {place.rating.toFixed(1)}
                {place.ratingCount != null && <span className="text-slate-400">({place.ratingCount.toLocaleString()})</span>}
              </span>
            )}
            {place.priceLevel != null && place.priceLevel > 0 && <span>{'₩'.repeat(place.priceLevel)}</span>}
            {found && (
              <span className="font-semibold text-brand-700 dark:text-brand-300">
                {found.dayIndex >= 0 ? `${found.dayIndex + 1}일차 · ${fmtDate(addDays(trip.startDate, found.dayIndex))}` : '가고 싶은 곳'}
              </span>
            )}
            {same && <span className="font-semibold text-amber-600">{same.dayIndex >= 0 ? `이미 ${same.dayIndex + 1}일차에 있어요` : '이미 가고 싶은 곳에 있어요'}</span>}
          </p>
          {place.address && <p className="mt-1 line-clamp-1 text-xs text-slate-400">{place.address}</p>}
          {hoursToday && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
              <Clock size={11} /> {hoursToday}
            </p>
          )}
          {loadingInfo && !hoursToday && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
              <Spinner size={11} /> 정보 불러오는 중…
            </p>
          )}
        </div>
      </div>
      {!compact && place.summary && <p className="px-3 pb-2 text-xs text-slate-500">{place.summary}</p>}
      {!compact && place.memo && <p className="mx-3 mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">📝 {place.memo}</p>}

      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3 py-2.5 dark:border-slate-800">
        {isPreview ? (
          <>
            <select className="input w-auto py-1.5 text-sm" value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {trip.days.map((d, i) => (
                <option key={d.id} value={i}>
                  {i + 1}일차 ({fmtDate(addDays(trip.startDate, i), false)})
                </option>
              ))}
            </select>
            <button className="btn-primary py-1.5" onClick={() => add(day)}>
              <Plus size={15} /> 일정에 추가
            </button>
            <button className="btn-soft py-1.5" onClick={() => add(-1)} title="가고 싶은 곳에 저장">
              <Heart size={15} /> 찜
            </button>
          </>
        ) : (
          <>
            <a className="btn-soft py-1.5" href={dirUrl} target="_blank" rel="noreferrer">
              <Navigation size={15} /> 길찾기
            </a>
            <button
              className="btn-ghost py-1.5 text-rose-600"
              onClick={() => {
                removePlace(trip.id, place.id);
                onClose();
              }}
            >
              <Trash2 size={15} /> 삭제
            </button>
          </>
        )}
        <div className="ml-auto flex items-center">
          {showTabelog && <TabelogButton trip={trip} place={place} variant="chip" />}
          <NaverBlogButton trip={trip} place={place} variant="chip" />
          {place.phone && (
            <a className="icon-btn h-8 w-8" href={`tel:${place.phone}`} title={place.phone}>
              <Phone size={15} />
            </a>
          )}
          {place.website && (
            <a className="icon-btn h-8 w-8" href={place.website} target="_blank" rel="noreferrer" title="웹사이트">
              <Globe size={15} />
            </a>
          )}
          <a className="icon-btn h-8 w-8" href={gmapsPlaceUrl(place)} target="_blank" rel="noreferrer" title="구글 지도에서 보기">
            <ExternalLink size={15} />
          </a>
        </div>
      </div>
      {!compact && (
        <div className="border-t border-slate-100 px-3 py-2 dark:border-slate-800">
          <p className="mb-1.5 text-[11px] font-semibold text-slate-400">이 근처에서 찾기</p>
          <NearbyChips center={place} />
        </div>
      )}
    </div>
  );
}
