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
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  GripVertical,
  ChevronDown,
  MoreHorizontal,
  CalendarPlus,
  Route,
  Trash2,
  Navigation,
  Clock,
  Bookmark,
  StickyNote,
  TramFront,
} from 'lucide-react';
import type { Place, Trip } from '../types';
import { toast, useApp, useMaps, useUI } from '../store';
import { aiConfigured, extractJSON, runAI } from '../lib/ai';
import { applyMoves, movesPrompt, type AIMoveItem } from '../lib/moves';
import { nav } from '../hooks/useHash';
import { useStable } from '../hooks/useStable';
import { computeDay, type DaySchedule } from '../lib/schedule';
import { movePlace } from '../lib/actions';
import { optimizeOrder, totalDistance } from '../lib/geo';
import {
  addDays,
  dayColor,
  fmtDate,
  fmtDistance,
  fmtDuration,
  fmtMin,
  fmtMoney,
  gmapsDirUrl,
  today,
  clsx,
} from '../lib/utils';
import type { DayWeather } from '../lib/external';
import { weatherInfo } from '../lib/external';
import { mergeText } from '../lib/text';
import { CommitInput, CommitTextarea, Menu, Empty, Spinner, CategoryIcon } from './ui';
import FillDayDialog from './FillDayDialog';
import { SortablePlace } from './ItineraryRows';

// 그릴 때마다 새로 만들면 끌기 손잡이가 모두 바뀐 것으로 보여 모든 줄을 다시 그린다
const MOUSE = { activationConstraint: { distance: 6 } };
const TOUCH = { activationConstraint: { delay: 180, tolerance: 6 } };
const KEYS = { coordinateGetter: sortableKeyboardCoordinates };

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
  const collapsed = useUI((s) => s.collapsed);
  const [fillDay, setFillDay] = useState<number | null>(null);
  const [wishOpen, setWishOpen] = useState(true);
  const selectedDay = useUI((s) => s.selectedDay);

  const schedules = useMemo(() => trip.days.map((d, i) => computeDay(trip, d, i)), [trip]);

  const sensors = useSensors(
    useSensor(PointerSensor, MOUSE),
    useSensor(TouchSensor, TOUCH),
    useSensor(KeyboardSensor, KEYS),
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

  // 여행 중에는 지난 날을 접어 두고 오늘부터 보이게 한다 (직접 펼치거나 접은 날은 그대로)
  const now = today();
  const ongoing = now >= trip.startDate && now <= trip.endDate;
  const isCollapsed = (dayId: string, i: number) => collapsed[dayId] ?? (ongoing && addDays(trip.startDate, i) < now);

  const toggle = useStable((i: number) => {
    const { id } = trip.days[i];
    useUI.getState().set({ collapsed: { ...collapsed, [id]: !isCollapsed(id, i) } });
  });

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
            collapsed={isCollapsed(day.id, i)}
            highlighted={selectedDay === i}
            isToday={addDays(trip.startDate, i) === now}
            onToggle={toggle}
            onFill={setFillDay}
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
  isToday,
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
  isToday: boolean;
  onToggle: (index: number) => void;
  onFill: (index: number) => void;
  onShowOnMap: (p: Place) => void;
}) {
  const day = trip.days[index];
  const updateTrip = useApp((s) => s.updateTrip);
  const date = addDays(trip.startDate, index);
  const color = dayColor(index);
  const [editTitle, setEditTitle] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const settings = useApp((s) => s.settings);
  const google = useMaps((s) => s.status === 'ready');
  const [movesBusy, setMovesBusy] = useState(false);
  // 무료 지도에서 대중교통 구간인데 안내가 없으면 버튼을 눈에 띄게 보여준다
  const needMoves = !google && schedule.stops.some((s) => s.leg && s.leg.mode === 'TRANSIT' && !s.leg.note);

  const aiMoves = async () => {
    if (day.places.length < 2) return toast('장소가 2곳 이상일 때 쓸 수 있어요');
    if (!aiConfigured(settings)) return toast('설정에서 AI 키를 넣으면 쓸 수 있어요', 'info', { label: '설정', run: () => nav('/settings') });
    setMovesBusy(true);
    const asked = day.places.map((p) => p.id);
    try {
      const { system, user } = movesPrompt(trip, index);
      const text = await runAI(settings, { system, messages: [{ role: 'user', content: user }], json: true });
      const moves = extractJSON<{ moves?: AIMoveItem[] }>(text).moves ?? [];
      let n = 0;
      updateTrip(trip.id, (t) => {
        n = applyMoves(t, index, moves, asked);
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
            onToggle(index);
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
            <div onClick={(e) => e.stopPropagation()}>
              <CommitInput
                autoFocus
                className="mt-1 py-1 text-sm"
                value={day.title}
                placeholder="이 날의 테마 (예: 시내 투어)"
                onCommit={(v) =>
                  updateTrip(trip.id, (t) => {
                    t.days[index].title = v.trim() || undefined;
                  })
                }
                onDone={() => setEditTitle(false)}
              />
            </div>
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
              { label: 'AI로 이 날 채우기', icon: <CalendarPlus size={15} />, onClick: () => onFill(index) },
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
          {(noteOpen || !!day.note) && (
            <div className="px-3 py-2 pl-16">
              <CommitTextarea
                className="min-h-14 py-1.5 text-sm"
                placeholder="이 날의 메모 (예약 시간, 준비물 등)"
                value={day.note}
                onCommit={(next, base) =>
                  updateTrip(trip.id, (t) => {
                    t.days[index].note = mergeText(base, next, t.days[index].note ?? '').trim() || undefined;
                  })
                }
                onDone={(text) => setNoteOpen(!!text.trim())}
              />
            </div>
          )}
          <DropList id={dayCid(index)} items={day.places.map((p) => p.id)}>
            {day.places.length === 0 ? (
              <Empty
                title="아직 비어 있는 날이에요"
                desc="장소를 검색하거나, 다른 날에서 끌어오거나, AI에게 맡겨보세요."
                action={
                  <button className="btn-outline" onClick={() => onFill(index)}>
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
