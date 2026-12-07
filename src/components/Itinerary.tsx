import { memo, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  GripVertical,
  ChevronDown,
  MoreHorizontal,
  CalendarPlus,
  Route,
  Map as MapIcon,
  Trash2,
  AlertTriangle,
  Star,
  ExternalLink,
  Navigation,
  Clock,
  Bookmark,
  Pin,
  CheckCircle2,
  Circle,
  ArrowUp,
  ArrowDown,
  StickyNote,
  TramFront,
} from 'lucide-react';
import { By } from './SharedUI';
import type { Place, Trip, TravelMode } from '../types';
import { toast, useApp, useMaps, useUI } from '../store';
import { aiConfigured, extractJSON, runAI } from '../lib/ai';
import { applyMoves, movesPrompt, type AIMoveItem } from '../lib/moves';
import { nav } from '../hooks/useHash';
import { computeDay, type DaySchedule, type Stop } from '../lib/schedule';
import { movePlace, removePlace, updatePlace } from '../lib/actions';
import { optimizeOrder, totalDistance } from '../lib/geo';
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
  today,
  clsx,
} from '../lib/utils';
import type { DayWeather } from '../lib/external';
import { weatherInfo } from '../lib/external';
import { Menu, NumberInput, Empty, Spinner, CategoryIcon, ModeIcon } from './ui';
import { todayHours } from './PlaceCard';
import FillDayDialog from './FillDayDialog';
import TabelogButton from './TabelogButton';
import NaverBlogButton from './NaverBlogButton';
import GrokCheck from './GrokCheck';

const WISH = 'container:wish';
const dayCid = (i: number) => `container:day:${i}`;

export default function Itinerary({
  trip,
  weather,
  onShowOnMap,
}: {
  trip: Trip;
  weather: Record<string, DayWeather>;
  onShowOnMap: (p: Place) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [fillDay, setFillDay] = useState<number | null>(null);
  const [wishOpen, setWishOpen] = useState(true);
  const selectedDay = useUI((s) => s.selectedDay);

  const schedules = useMemo(() => trip.days.map((d, i) => computeDay(trip, d, i)), [trip]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const containerOf = (id: string): number | null => {
    if (id === WISH) return -1;
    if (id.startsWith('container:day:')) return Number(id.split(':')[2]);
    const di = trip.days.findIndex((d) => d.places.some((p) => p.id === id));
    if (di >= 0) return di;
    if (trip.wishlist.some((p) => p.id === id)) return -1;
    return null;
  };
  const listOf = (c: number) => (c >= 0 ? trip.days[c].places : trip.wishlist);

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const aid = String(active.id);
    const oid = String(over.id);
    if (aid === oid) return;
    const to = containerOf(oid);
    if (to == null) return;
    const list = listOf(to);
    const overIdx = list.findIndex((p) => p.id === oid);
    movePlace(trip.id, aid, to, overIdx >= 0 ? overIdx : list.length);
  };

  const activePlace = activeId ? [...trip.days.flatMap((d) => d.places), ...trip.wishlist].find((p) => p.id === activeId) : null;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className="space-y-3">
        {trip.days.map((day, i) => (
          <DaySection
            key={day.id}
            trip={trip}
            index={i}
            schedule={schedules[i]}
            weather={weather[addDays(trip.startDate, i)]}
            collapsed={!!collapsed[day.id]}
            highlighted={selectedDay === i}
            onToggle={() => setCollapsed((c) => ({ ...c, [day.id]: !c[day.id] }))}
            onFill={() => setFillDay(i)}
            onShowOnMap={onShowOnMap}
          />
        ))}

        <section className="card overflow-hidden">
          <button className="flex w-full items-center gap-2.5 px-4 py-3 text-left" onClick={() => setWishOpen((o) => !o)}>
            <Bookmark size={16} strokeWidth={1.8} className="text-slate-500" />
            <span className="display flex-1 text-[17px]">
              가고 싶은 곳 <span className="ml-0.5 font-sans text-sm font-medium tracking-normal text-slate-400">{trip.wishlist.length}</span>
            </span>
            <ChevronDown size={18} className={clsx('text-slate-400 transition', !wishOpen && '-rotate-90')} />
          </button>
          {wishOpen && (
            <DropList id={WISH} items={trip.wishlist.map((p) => p.id)}>
              {trip.wishlist.length === 0 ? (
                <p className="px-4 pb-4 text-sm text-slate-400">아직 날짜를 정하지 못한 장소를 여기 모아두세요. 끌어서 원하는 날로 옮길 수 있어요.</p>
              ) : (
                <div className="px-2 pb-2">
                  {trip.wishlist.map((p) => (
                    <SortablePlace key={p.id} trip={trip} place={p} dayIndex={-1} onShowOnMap={onShowOnMap} />
                  ))}
                </div>
              )}
            </DropList>
          )}
        </section>
      </div>
      <DragOverlay dropAnimation={null}>
        {activePlace ? (
          <div className="card flex items-center gap-2 border-slate-900 px-3 py-2.5 shadow-2xl dark:border-slate-200">
            <GripVertical size={16} className="text-slate-400" />
            <CategoryIcon category={activePlace.category} className="text-slate-500" />
            <span className="font-semibold">{activePlace.name}</span>
          </div>
        ) : null}
      </DragOverlay>
      <FillDayDialog trip={trip} dayIndex={fillDay} onClose={() => setFillDay(null)} />
    </DndContext>
  );
}

function DropList({ id, items, children }: { id: string; items: string[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <SortableContext id={id} items={items} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} className={clsx('min-h-6 transition-colors', isOver && 'bg-slate-100 dark:bg-slate-800/50')}>
        {children}
      </div>
    </SortableContext>
  );
}

const DaySection = memo(function DaySection({
  trip,
  index,
  schedule,
  weather,
  collapsed,
  highlighted,
  onToggle,
  onFill,
  onShowOnMap,
}: {
  trip: Trip;
  index: number;
  schedule: DaySchedule;
  weather?: DayWeather;
  collapsed: boolean;
  highlighted: boolean;
  onToggle: () => void;
  onFill: () => void;
  onShowOnMap: (p: Place) => void;
}) {
  const day = trip.days[index];
  const updateTrip = useApp((s) => s.updateTrip);
  const date = addDays(trip.startDate, index);
  const isToday = date === today();
  const color = dayColor(index);
  const [editTitle, setEditTitle] = useState(false);
  const [noteOpen, setNoteOpen] = useState(!!day.note);
  const settings = useApp((s) => s.settings);
  const google = useMaps((s) => s.status === 'ready');
  const [movesBusy, setMovesBusy] = useState(false);
  // 무료 지도에서 대중교통 구간인데 안내가 없으면 버튼을 눈에 띄게 보여준다
  const needMoves = !google && schedule.stops.some((s) => s.leg && s.leg.mode === 'TRANSIT' && !s.leg.note);

  const aiMoves = async () => {
    if (day.places.length < 2) return toast('장소가 2곳 이상일 때 쓸 수 있어요');
    if (!aiConfigured(settings)) return toast('설정에서 AI 키를 넣으면 쓸 수 있어요', 'info', { label: '설정', run: () => nav('/settings') });
    setMovesBusy(true);
    try {
      const { system, user } = movesPrompt(trip, index);
      const text = await runAI(settings, { system, messages: [{ role: 'user', content: user }], json: true });
      const moves = extractJSON<{ moves?: AIMoveItem[] }>(text).moves ?? [];
      let n = 0;
      updateTrip(trip.id, (t) => {
        n = applyMoves(t, index, moves);
      });
      if (n) toast(`${n}개 구간에 이동 방법을 넣었어요`, 'success', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
      else toast('AI가 이동 방법을 주지 않았어요. 다시 시도해 주세요', 'error');
    } catch (e) {
      toast(`AI 이동 안내 실패: ${(e as Error).message}`, 'error');
    } finally {
      setMovesBusy(false);
    }
  };

  const optimize = () => {
    if (day.places.length < 3) return toast('장소가 3곳 이상일 때 최적화할 수 있어요');
    const last = day.places[day.places.length - 1];
    const keepLast = last.category === 'hotel' || last.category === 'transport' || !!last.fixedTime;
    const before = totalDistance(day.places);
    const next = optimizeOrder(day.places, { keepFirst: true, keepLast });
    const after = totalDistance(next);
    if (after >= before - 50) return toast('이미 효율적인 동선이에요');
    updateTrip(trip.id, (t) => {
      t.days[index].places = next.map((p) => ({ ...p }));
    });
    toast(`동선을 정리했어요 (직선거리 ${fmtDistance(before - after)} 단축)`, 'success', {
      label: '실행취소',
      run: () => useApp.getState().undo(trip.id),
    });
  };

  const w = weather ? weatherInfo(weather.code) : null;

  return (
    <section
      id={`day-${index}`}
      className={clsx('card overflow-hidden transition', highlighted && 'ring-2')}
      style={highlighted ? ({ '--tw-ring-color': color + '80' } as React.CSSProperties) : undefined}
    >
      <div className="flex items-start gap-3 px-3 pb-2 pt-3.5" onClick={() => useUI.getState().set({ selectedDay: index })}>
        <button
          className="flex w-10 shrink-0 flex-col items-center"
          style={{ color }}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          title={collapsed ? '펼치기' : '접기'}
        >
          <span className="display text-[30px] leading-[0.9]">{index + 1}</span>
          <span className="mt-1 text-[10px] font-semibold tracking-[0.1em]">일차</span>
        </button>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="display text-[17px]">
              {fmtDate(date)}
              {isToday && <span className="badge ml-1.5 bg-brand-600 align-middle font-sans tracking-normal text-white">오늘</span>}
            </span>
            {w && (
              <span className="text-xs text-slate-500" title={weather!.kind === 'lastyear' ? '작년 같은 날 날씨' : '일기예보'}>
                {w[0]} {Math.round(weather!.tmin)}°/{Math.round(weather!.tmax)}°
                {weather!.rain != null && weather!.rain >= 30 && <span className="text-sky-600"> 비 {weather!.rain}%</span>}
                {weather!.kind === 'lastyear' && <span className="text-slate-400"> (작년)</span>}
              </span>
            )}
          </div>
          {editTitle ? (
            <input
              autoFocus
              className="input mt-1 py-1 text-sm"
              defaultValue={day.title}
              placeholder="이 날의 테마 (예: 시내 투어)"
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => {
                const v = e.target.value.trim();
                updateTrip(trip.id, (t) => {
                  t.days[index].title = v || undefined;
                });
                setEditTitle(false);
              }}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <button
              className="block max-w-full truncate text-left text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              onClick={(e) => {
                e.stopPropagation();
                setEditTitle(true);
              }}
            >
              {day.title || '+ 테마 추가'}
            </button>
          )}
        </div>
        <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
          <Menu
            trigger={
              <button className="icon-btn" aria-label="일차 메뉴">
                <MoreHorizontal size={18} />
              </button>
            }
            items={[
              { label: 'AI로 이 날 채우기', icon: <CalendarPlus size={15} />, onClick: onFill },
              { label: 'AI 이동 안내 (노선·환승)', icon: <TramFront size={15} />, onClick: aiMoves, hidden: day.places.length < 2 },
              { label: '동선 최적화', icon: <Route size={15} />, onClick: optimize },
              {
                label: '구글 지도로 경로 열기',
                icon: <Navigation size={15} />,
                onClick: () => window.open(gmapsDirUrl(day.places, trip.defaultMode), '_blank'),
                hidden: day.places.length < 1,
              },
              { label: '메모 쓰기', icon: <StickyNote size={15} />, onClick: () => setNoteOpen(true) },
              'sep',
              {
                label: '이 날 일정 비우기',
                icon: <Trash2 size={15} />,
                danger: true,
                hidden: day.places.length === 0,
                onClick: () => {
                  updateTrip(trip.id, (t) => {
                    t.wishlist.push(...t.days[index].places);
                    t.days[index].places = [];
                  });
                  toast('장소를 가고 싶은 곳으로 옮겼어요', 'info', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
                },
              },
            ]}
          />
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-3 pb-2.5 pl-16 text-xs text-slate-500 dark:border-slate-800">
            <label className="flex items-center gap-1">
              <Clock size={12} /> 시작
              <input
                type="time"
                className="rounded-md border border-slate-300 bg-transparent px-1 py-0.5 text-xs dark:border-slate-700"
                value={day.startTime}
                onChange={(e) =>
                  e.target.value &&
                  updateTrip(trip.id, (t) => {
                    t.days[index].startTime = e.target.value;
                  })
                }
              />
            </label>
            {schedule.stops.length > 0 && (
              <>
                <span>~ {fmtMin(schedule.end)} 종료</span>
                <span>이동 {fmtDuration(schedule.travelMin)}</span>
                <span>{fmtDistance(schedule.distanceM)}</span>
                {schedule.cost > 0 && <span>약 {fmtMoney(schedule.cost, trip.localCurrency)}/인</span>}
              </>
            )}
            {(needMoves || movesBusy) && day.places.length >= 2 && (
              <button
                className="flex items-center gap-1 font-semibold text-violet-700 underline decoration-violet-300 underline-offset-2 hover:decoration-violet-700 disabled:opacity-60 dark:text-violet-300"
                onClick={aiMoves}
                disabled={movesBusy}
                title="AI가 장소 사이 대중교통 노선·환승·소요시간을 알려줘요"
              >
                {movesBusy ? <Spinner size={11} /> : <TramFront size={12} />} {movesBusy ? '찾는 중…' : 'AI 이동 안내'}
              </button>
            )}
          </div>
          <GrokCheck trip={trip} index={index} />
          {noteOpen && (
            <div className="px-3 py-2 pl-16">
              <textarea
                className="input min-h-14 py-1.5 text-sm"
                placeholder="이 날의 메모 (예약 시간, 준비물 등)"
                defaultValue={day.note}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  updateTrip(trip.id, (t) => {
                    t.days[index].note = v || undefined;
                  });
                  if (!v) setNoteOpen(false);
                }}
              />
            </div>
          )}
          <DropList id={dayCid(index)} items={day.places.map((p) => p.id)}>
            {day.places.length === 0 ? (
              <Empty
                title="아직 비어 있는 날이에요"
                desc="장소를 검색하거나, 다른 날에서 끌어오거나, AI에게 맡겨보세요."
                action={
                  <button className="btn-outline" onClick={onFill}>
                    <CalendarPlus size={15} /> AI로 채우기
                  </button>
                }
              />
            ) : (
              <div className="px-2 py-1.5">
                {schedule.stops.map((s, k) => (
                  <SortablePlace
                    key={s.place.id}
                    trip={trip}
                    place={s.place}
                    dayIndex={index}
                    order={k + 1}
                    stop={s}
                    date={date}
                    onShowOnMap={onShowOnMap}
                    isLast={k === schedule.stops.length - 1}
                    nextPlace={day.places[k + 1]}
                  />
                ))}
              </div>
            )}
          </DropList>
        </>
      )}
    </section>
  );
});

function SortablePlace(props: {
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
      <PlaceRow {...props} dragHandle={{ ...attributes, ...listeners }} />
    </div>
  );
}

function PlaceRow({
  trip,
  place,
  dayIndex,
  order,
  stop,
  date,
  isLast,
  nextPlace,
  onShowOnMap,
  dragHandle,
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
  dragHandle: Record<string, unknown>;
}) {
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
          {...dragHandle}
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
}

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
          <input className="input py-1.5 text-sm" defaultValue={place.name} onBlur={(e) => e.target.value.trim() && upd({ name: e.target.value.trim() })} />
        </div>
      </div>
      <div>
        <label className="label">메모</label>
        <textarea className="input min-h-14 py-1.5 text-sm" placeholder="예약 번호, 꼭 먹을 메뉴, 팁…" defaultValue={place.memo} onBlur={(e) => upd({ memo: e.target.value.trim() || undefined })} />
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
