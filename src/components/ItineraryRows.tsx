/** 일정 화면의 한 줄: 장소 행, 이동 구간 행, 장소 편집 */
import { memo, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  GripVertical,
  ChevronDown,
  Map as MapIcon,
  Trash2,
  AlertTriangle,
  Star,
  ExternalLink,
  Navigation,
  Clock,
  Pin,
  CheckCircle2,
  Circle,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { By } from './SharedUI';
import type { Place, Trip, TravelMode } from '../types';
import { toast, useApp, useUI } from '../store';
import { type Stop } from '../lib/schedule';
import { movePlace, removePlace, updatePlace } from '../lib/actions';
import { findPlace } from '../lib/trip';
import {
  addDays,
  CATEGORY_META,
  dayColor,
  fmtDate,
  fmtDistance,
  fmtDuration,
  fmtMin,
  fmtMoney,
  gmapsDirUrl,
  gmapsPlaceUrl,
  isJapan,
  MODE_META,
  clsx,
} from '../lib/utils';
import { mergeText } from '../lib/text';
import { CommitInput, CommitTextarea, Menu, NumberInput, CategoryIcon, ModeIcon } from './ui';
import { todayHours } from './PlaceCard';
import TabelogButton from './TabelogButton';
import NaverBlogButton from './NaverBlogButton';

type DragProps = Pick<ReturnType<typeof useSortable>, 'attributes' | 'listeners'>;

// 줄이 수십 개라 memo로 감싼다. 끌어 옮기거나 날씨가 도착할 때 바뀌지 않은 줄까지 다시 그리면 휴대폰에서 버벅인다
export const SortablePlace = memo(function SortablePlace(props: {
  trip: Trip;
  place: Place;
  dayIndex: number;
  order?: number;
  stop?: Stop;
  date?: string;
  isLast?: boolean;
  nextPlace?: Place;
  onShowOnMap: (p: Place) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.place.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }}
    >
      <PlaceRow {...props} attributes={attributes} listeners={listeners} />
    </div>
  );
});

const PlaceRow = memo(function PlaceRow({
  trip,
  place,
  dayIndex,
  order,
  stop,
  date,
  isLast,
  nextPlace,
  onShowOnMap,
  attributes,
  listeners,
}: {
  trip: Trip;
  place: Place;
  dayIndex: number;
  order?: number;
  stop?: Stop;
  date?: string;
  isLast?: boolean;
  nextPlace?: Place;
  onShowOnMap: (p: Place) => void;
} & DragProps) {
  const selected = useUI((s) => s.selectedPlaceId === place.id);
  const [open, setOpen] = useState(false);
  const cat = CATEGORY_META[place.category];
  const color = dayIndex >= 0 ? dayColor(dayIndex) : '#a19a8c';

  return (
    <div>
      <div
        className={clsx(
          'group flex items-center gap-2 rounded-xl px-1.5 py-2 transition-colors',
          selected ? 'bg-slate-100 dark:bg-slate-800/80' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50',
        )}
      >
        <button
          {...attributes}
          {...listeners}
          className="touch-none cursor-grab p-1 text-slate-300 hover:text-slate-500 active:cursor-grabbing dark:text-slate-700"
          aria-label="끌어서 순서 바꾸기"
        >
          <GripVertical size={16} />
        </button>
        <div
          className={clsx('grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white', place.visited && 'opacity-40')}
          style={{ background: color }}
        >
          {order ?? '♥'}
        </div>
        <button
          className="min-w-0 flex-1 text-left"
          onClick={() => {
            setOpen((o) => !o);
            useUI.getState().set({ selectedPlaceId: place.id, preview: null, ...(dayIndex >= 0 ? { selectedDay: dayIndex } : {}) });
          }}
        >
          <div className="flex items-center gap-1.5">
            <span className={clsx('truncate font-semibold', place.visited && 'text-slate-400 line-through')}>{place.name}</span>
            <span className="shrink-0 text-slate-400" title={cat.label}>
              <CategoryIcon category={place.category} size={12} />
            </span>
            {place.rating != null && (
              <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-amber-600">
                <Star size={10} fill="currentColor" />
                {place.rating.toFixed(1)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            {stop && (
              <span className={clsx('inline-flex items-center gap-0.5 font-semibold text-slate-700 dark:text-slate-300', place.fixedTime && 'text-brand-700 dark:text-brand-300')}>
                {place.fixedTime && <Pin size={11} strokeWidth={2.2} aria-label="고정 시각" />}
                {fmtMin(stop.arrive)}–{fmtMin(stop.depart)}
              </span>
            )}
            <span>{fmtDuration(place.duration)}</span>
            {place.cost ? <span>{fmtMoney(place.cost, trip.localCurrency)}</span> : null}
            {place.memo && <span className="max-w-[13rem] truncate text-slate-400">— {place.memo}</span>}
            <By name={place.by} />
          </div>
          {stop && stop.warnings.length > 0 && (
            <div className="mt-0.5 flex items-start gap-1 text-[11px] font-medium text-amber-600">
              <AlertTriangle size={11} className="mt-0.5 shrink-0" />
              <span>{stop.warnings.join(' · ')}</span>
            </div>
          )}
        </button>
        {place.photoUrl && <img src={place.photoUrl} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />}
        <button
          className="icon-btn h-8 w-8"
          onClick={() => updatePlace(trip.id, place.id, { visited: !place.visited })}
          title={place.visited ? '방문 취소' : '방문 완료'}
        >
          {place.visited ? <CheckCircle2 size={17} className="text-emerald-500" /> : <Circle size={17} />}
        </button>
      </div>

      {open && <PlaceEditor trip={trip} place={place} dayIndex={dayIndex} date={date} onShowOnMap={onShowOnMap} />}

      {stop?.leg && !isLast && nextPlace && <LegRow trip={trip} from={place} to={nextPlace} stop={stop} />}
    </div>
  );
});

function LegRow({ trip, from, to, stop }: { trip: Trip; from: Place; to: Place; stop: Stop }) {
  const leg = stop.leg!;
  const mode = leg.mode;
  const est = leg.source === 'estimate';
  return (
    <div className="ml-[2.95rem] border-l border-dashed border-slate-300 py-1 pl-4 text-xs text-slate-500 dark:border-slate-700">
    <div className="flex items-center gap-2">
      <Menu
        align="left"
        trigger={
          <button className="flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800" title="이동수단 바꾸기">
            <ModeIcon mode={mode} />
            <span className="font-medium text-slate-600 dark:text-slate-300">{fmtDuration(leg.durationSec / 60)}</span>
            <span>· {fmtDistance(leg.distanceM)}</span>
            {est && <span className="text-slate-400" title="실제 경로가 없어 직선거리로 추정 (AI 이동 안내로 보완 가능)">(추정)</span>}
            {leg.source === 'ai' && <span className="text-violet-500" title="AI가 알려 준 소요시간">(AI)</span>}
            <ChevronDown size={12} />
          </button>
        }
        items={(Object.keys(MODE_META) as TravelMode[]).map((m) => ({
          label: `${MODE_META[m].label}${m === mode ? ' ✓' : ''}`,
          icon: <ModeIcon mode={m} size={15} />,
          onClick: () => updatePlace(trip.id, from.id, { modeToNext: m === trip.defaultMode ? undefined : m }),
        }))}
      />
      <a className="ml-auto flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800" href={gmapsDirUrl([from, to], mode)} target="_blank" rel="noreferrer">
        <Navigation size={11} /> 길찾기
      </a>
    </div>
    {leg.note && <p className="mt-0.5 pl-1.5 text-[11px] leading-snug text-violet-700 dark:text-violet-300">{leg.note.text}</p>}
    </div>
  );
}

/** 저장하는 순간의 메모 (쓰는 사이 친구가 고쳤을 수 있다) */
const memoNow = (tripId: string, placeId: string) => {
  const t = useApp.getState().trips.find((x) => x.id === tripId);
  return (t && findPlace(t, placeId)?.place.memo) ?? '';
};

const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600];

function PlaceEditor({
  trip,
  place,
  dayIndex,
  date,
  onShowOnMap,
}: {
  trip: Trip;
  place: Place;
  dayIndex: number;
  date?: string;
  onShowOnMap: (p: Place) => void;
}) {
  const upd = (patch: Partial<Place>) => updatePlace(trip.id, place.id, patch);
  const list = dayIndex >= 0 ? trip.days[dayIndex].places : trip.wishlist;
  const idx = list.findIndex((p) => p.id === place.id);
  const hours = todayHours(place, date);
  const [showHours, setShowHours] = useState(false);

  return (
    <div className="anim-fade mx-1.5 mb-2 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div>
          <label className="label">머무는 시간</label>
          <select className="input py-1.5 text-sm" value={DURATIONS.includes(place.duration) ? place.duration : 'x'} onChange={(e) => upd({ duration: Number(e.target.value) })}>
            {!DURATIONS.includes(place.duration) && <option value="x">{fmtDuration(place.duration)}</option>}
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {fmtDuration(d)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">도착 시각 고정</label>
          <div className="flex gap-1">
            <input type="time" className="input py-1.5 text-sm" value={place.fixedTime ?? ''} onChange={(e) => upd({ fixedTime: e.target.value || undefined })} />
          </div>
        </div>
        <div>
          <label className="label">1인 비용 ({trip.localCurrency})</label>
          <NumberInput className="py-1.5 text-sm" value={place.cost} onChange={(v) => upd({ cost: v })} placeholder="0" />
        </div>
        <div>
          <label className="label">분류</label>
          <select className="input py-1.5 text-sm" value={place.category} onChange={(e) => upd({ category: e.target.value as Place['category'] })}>
            {Object.entries(CATEGORY_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">일정 이동</label>
          <select
            className="input py-1.5 text-sm"
            value={dayIndex}
            onChange={(e) => {
              const to = Number(e.target.value);
              movePlace(trip.id, place.id, to);
              toast(to >= 0 ? `${to + 1}일차로 옮겼어요` : '가고 싶은 곳으로 옮겼어요');
            }}
          >
            {trip.days.map((d, i) => (
              <option key={d.id} value={i}>
                {i + 1}일차 ({fmtDate(addDays(trip.startDate, i), false)})
              </option>
            ))}
            <option value={-1}>가고 싶은 곳</option>
          </select>
        </div>
        <div>
          <label className="label">이름</label>
          <CommitInput className="py-1.5 text-sm" value={place.name} onCommit={(v) => v.trim() && upd({ name: v.trim() })} />
        </div>
      </div>
      <div>
        <label className="label">메모</label>
        <CommitTextarea
          className="min-h-14 py-1.5 text-sm"
          placeholder="예약 번호, 꼭 먹을 메뉴, 팁…"
          value={place.memo}
          onCommit={(next, base) => upd({ memo: mergeText(base, next, memoNow(trip.id, place.id)).trim() || undefined })}
        />
      </div>
      {place.hours?.length ? (
        <div className="text-xs text-slate-500">
          <button className="flex items-center gap-1 font-medium" onClick={() => setShowHours((s) => !s)}>
            <Clock size={12} /> {hours ?? '영업시간'} <ChevronDown size={12} className={clsx(!showHours && '-rotate-90')} />
          </button>
          {showHours && (
            <ul className="mt-1 space-y-0.5 pl-4">
              {place.hours.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="btn-outline py-1.5 text-xs" onClick={() => onShowOnMap(place)}>
          <MapIcon size={14} /> 지도
        </button>
        <a className="btn-outline py-1.5 text-xs" href={gmapsPlaceUrl(place)} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> 구글 지도
        </a>
        {(place.category === 'food' || place.category === 'cafe') && isJapan(trip.destination.countryCode, place.address) && (
          <TabelogButton trip={trip} place={place} variant="button" />
        )}
        <NaverBlogButton trip={trip} place={place} variant="button" />
        <button className="icon-btn h-8 w-8" disabled={idx <= 0} onClick={() => movePlace(trip.id, place.id, dayIndex, idx - 1)} title="위로">
          <ArrowUp size={15} />
        </button>
        <button className="icon-btn h-8 w-8" disabled={idx >= list.length - 1} onClick={() => movePlace(trip.id, place.id, dayIndex, idx + 1)} title="아래로">
          <ArrowDown size={15} />
        </button>
        <button className="btn-ghost ml-auto py-1.5 text-xs text-rose-600" onClick={() => removePlace(trip.id, place.id)}>
          <Trash2 size={14} /> 삭제
        </button>
      </div>
    </div>
  );
}
