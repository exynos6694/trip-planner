import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Undo2,
  Share2,
  CalendarPlus,
  MoreHorizontal,
  Compass,
  Pencil,
  RefreshCcw,
  Printer,
  Trash2,
  CalendarDays,
  Map as MapIcon,
  Wallet,
  ListChecks,
  Ticket,
  MessageCircle,
  Copy,
} from 'lucide-react';
import { SyncBadge, deleteWarning } from '../components/SharedUI';
import type { Place, Trip } from '../types';
import { googleEnabledOf, toast, useApp, useMaps, useTrip, useUI, type MobileTab } from '../store';
import { useIsDesktop } from '../hooks/useMedia';
import { nav } from '../hooks/useHash';
import { useLegComputer } from '../lib/useLegs';
import { fetchWeather, weatherInfo, type DayWeather } from '../lib/external';
import { computeDay } from '../lib/schedule';
import { cloneTrip } from '../lib/trip';
import { addDays, dDay, diffDays, fmtDate, fmtMin, fmtRange, gmapsDirUrl, today, MODE_META, clsx } from '../lib/utils';
import MapView from '../components/MapView';
import Itinerary from '../components/Itinerary';
import BudgetTab from '../components/BudgetTab';
import ChecklistTab from '../components/ChecklistTab';
import MoreTab from '../components/MoreTab';
import ChatPanel from '../components/ChatPanel';
import ShareDialog from '../components/ShareDialog';
import TripForm from '../components/TripForm';
import AIPlanner from '../components/AIPlanner';
import PlaceSearch from '../components/PlaceSearch';
import { Menu, Empty, ModeIcon, CategoryIcon } from '../components/ui';
import { progressOf } from '../lib/checklist';
import { useSync } from '../lib/sync';
import { getMe } from '../lib/me';

type DeskTab = Exclude<MobileTab, 'map'>;

const TABS: { id: MobileTab; label: string; icon: typeof CalendarDays }[] = [
  { id: 'plan', label: '일정', icon: CalendarDays },
  { id: 'map', label: '지도', icon: MapIcon },
  { id: 'budget', label: '경비', icon: Wallet },
  { id: 'check', label: '준비물', icon: ListChecks },
  { id: 'more', label: '예약·메모', icon: Ticket },
];

export default function TripPage({ id }: { id: string; tab?: string }) {
  const trip = useTrip(id);
  if (!trip) {
    return (
      <div className="grid h-dvh place-items-center">
        <Empty icon={<Compass size={28} strokeWidth={1.4} />} title="여행을 찾을 수 없어요" action={<button className="btn-primary" onClick={() => nav('/')}>홈으로</button>} />
      </div>
    );
  }
  return <TripView trip={trip} />;
}

function TripView({ trip }: { trip: Trip }) {
  const isDesktop = useIsDesktop();
  const mapsStatus = useMaps((s) => s.status);
  const wantGoogle = useApp((s) => googleEnabledOf(s.settings));
  const undo = useApp((s) => s.undo);
  const canUndo = useApp((s) => s.past.some((p) => p.tripId === trip.id));
  const deleteTrip = useApp((s) => s.deleteTrip);
  const addTrip = useApp((s) => s.addTrip);
  const updateTrip = useApp((s) => s.updateTrip);
  const { mobileTab, chatOpen, set } = useUI();
  const [deskTab, setDeskTab] = useState<DeskTab>('plan');
  const [shareOpen, setShareOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [weather, setWeather] = useState<Record<string, DayWeather>>({});

  // 구글을 쓰기로 했으면 구글이 뜰 때까지 기다렸다가 계산 (실패하면 무료 경로로)
  useLegComputer(trip, mapsStatus === 'ready', !wantGoogle || mapsStatus === 'ready' || mapsStatus === 'error');

  // 여행 열 때 화면 상태 초기화
  useEffect(() => {
    const d = dDay(trip.startDate, trip.endDate);
    set({
      selectedDay: d.state === 'ongoing' ? Math.min(trip.days.length - 1, diffDays(trip.startDate, today())) : null,
      selectedPlaceId: null,
      preview: null,
      nearby: [],
      chatOpen: false,
      mobileTab: 'plan',
      // 다른 여행에서 남은 지도 초점이 새 여행 지도를 엉뚱한 곳으로 옮기지 않게
      focus: null,
    });
    document.title = `${trip.title} · 여행 플래너`;
    return () => {
      document.title = '여행 플래너';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  useEffect(() => {
    let alive = true;
    fetchWeather(trip.destination.lat, trip.destination.lng, trip.startDate, trip.endDate).then((list) => {
      if (alive) setWeather(Object.fromEntries(list.map((w) => [w.date, w])));
    });
    return () => {
      alive = false;
    };
  }, [trip.destination.lat, trip.destination.lng, trip.startDate, trip.endDate]);

  // Ctrl/Cmd + Z 실행취소
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (undo(trip.id)) toast('실행취소했어요');
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [trip.id, undo]);

  const showOnMap = (p: Place) => {
    const di = trip.days.findIndex((d) => d.places.some((x) => x.id === p.id));
    set({ selectedPlaceId: p.id, preview: null, ...(di >= 0 ? { selectedDay: di } : {}), ...(isDesktop ? {} : { mobileTab: 'map' as MobileTab }) });
    useUI.getState().focusOn(p.lat, p.lng, 15);
  };

  const print = () => window.print();

  const header = (
    <header className="safe-top no-print border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-0.5 px-2 py-2">
        <button className="icon-btn" onClick={() => nav('/')} aria-label="뒤로">
          <ArrowLeft size={20} />
        </button>
        <button className="min-w-0 flex-1 px-1 text-left" onClick={() => setEditOpen(true)} title="여행 정보 수정">
          <p className="display truncate text-[17px] leading-tight">{trip.title}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {fmtRange(trip.startDate, trip.endDate)} · {trip.destination.name} ·{' '}
            <span className="font-semibold text-brand-600 dark:text-brand-400">{dDay(trip.startDate, trip.endDate).label}</span>
          </p>
        </button>
        <SyncBadge />
        {canUndo && (
          <button className="icon-btn" title="실행취소 (Ctrl+Z)" onClick={() => undo(trip.id)}>
            <Undo2 size={18} />
          </button>
        )}
        <button className="icon-btn" title="AI로 일정 채우기" onClick={() => setAiOpen(true)}>
          <CalendarPlus size={18} />
        </button>
        <button className="icon-btn" title="공유" onClick={() => setShareOpen(true)}>
          <Share2 size={18} />
        </button>
        <Menu
          trigger={
            <button className="icon-btn" aria-label="더보기">
              <MoreHorizontal size={18} />
            </button>
          }
          items={[
            { label: '여행 정보 수정', icon: <Pencil size={15} />, onClick: () => setEditOpen(true) },
            {
              label: '이동시간 다시 계산',
              icon: <RefreshCcw size={15} />,
              onClick: () => {
                updateTrip(trip.id, (t) => void (t.legs = {}), { undoable: false });
                toast('경로를 다시 계산하는 중…');
              },
            },
            { label: '인쇄 · PDF 저장', icon: <Printer size={15} />, onClick: print },
            {
              label: '복제',
              icon: <Copy size={15} />,
              onClick: () => {
                const c = cloneTrip(trip);
                addTrip(c);
                nav(`/trip/${c.id}`);
                toast('복제본을 열었어요', 'success');
              },
            },
            'sep',
            {
              label: '여행 삭제',
              icon: <Trash2 size={15} />,
              danger: true,
              onClick: () => {
                if (!confirm(`'${trip.title}'을(를) 삭제할까요? 되돌릴 수 없어요.${deleteWarning()}`)) return;
                deleteTrip(trip.id);
                nav('/');
              },
            },
          ]}
        />
      </div>
    </header>
  );

  const planContent = (
    <div className="space-y-3">
      {!isDesktop && (
        <PlaceSearch bias={trip.destination} onPicked={() => set({ mobileTab: 'map' })} />
      )}
      <TodayCard trip={trip} weather={weather} />
      <Itinerary trip={trip} weather={weather} onShowOnMap={showOnMap} />
    </div>
  );

  const tabContent = (t: DeskTab) =>
    t === 'plan' ? planContent : t === 'budget' ? <BudgetTab trip={trip} /> : t === 'check' ? <ChecklistTab trip={trip} /> : <MoreTab trip={trip} />;

  const dialogs = (
    <>
      <ShareDialog trip={trip} open={shareOpen} onClose={() => setShareOpen(false)} onPrint={print} />
      <TripForm open={editOpen} onClose={() => setEditOpen(false)} trip={trip} />
      <AIPlanner open={aiOpen} onClose={() => setAiOpen(false)} trip={trip} />
      <PrintView trip={trip} />
    </>
  );

  if (isDesktop) {
    return (
      <div className="relative flex h-dvh overflow-hidden">
        <aside className="no-print flex w-[440px] shrink-0 flex-col border-r border-slate-200 bg-slate-50 xl:w-[500px] dark:border-slate-800 dark:bg-slate-950">
          {header}
          <nav className="flex gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
            {TABS.filter((t) => t.id !== 'map').map((t) => (
              <button
                key={t.id}
                onClick={() => setDeskTab(t.id as DeskTab)}
                className={clsx(
                  '-mb-px border-b-2 py-2.5 text-sm font-semibold transition-colors',
                  deskTab === t.id ? 'border-slate-900 text-slate-900 dark:border-slate-100 dark:text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
                )}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="scroll-thin flex-1 overflow-y-auto p-3">{tabContent(deskTab)}</div>
        </aside>
        <main className="no-print relative flex-1">
          <MapView trip={trip} className="h-full w-full" />
          {!chatOpen && (
            <button
              className="btn absolute right-3 top-3 z-30 border border-slate-900 bg-slate-900 text-white shadow-lg hover:bg-slate-700 dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
              onClick={() => set({ chatOpen: true })}
            >
              <MessageCircle size={16} /> AI 비서
            </button>
          )}
        </main>
        {chatOpen && (
          <div className="no-print anim-fade absolute inset-y-0 right-0 z-40 w-[420px] border-l border-slate-200 shadow-2xl dark:border-slate-800">
            <ChatPanel trip={trip} onClose={() => set({ chatOpen: false })} />
          </div>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {header}
      <div className={clsx('no-print relative flex-1', mobileTab === 'map' ? 'overflow-hidden' : 'scroll-thin overflow-y-auto px-3 pb-24 pt-3')}>
        {mobileTab === 'map' ? <MapView trip={trip} className="h-full w-full" /> : tabContent(mobileTab as DeskTab)}
      </div>
      {mobileTab !== 'map' && (
        <button
          className="no-print fixed bottom-[72px] right-4 z-30 flex h-11 items-center gap-1.5 rounded-full bg-slate-900 pl-3.5 pr-4 text-sm font-semibold text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
          onClick={() => set({ chatOpen: true })}
          aria-label="AI 비서"
        >
          <MessageCircle size={17} /> AI 비서
        </button>
      )}
      <nav className="safe-bottom no-print z-30 grid grid-cols-5 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => set({ mobileTab: t.id })}
            className={clsx(
              'relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-semibold transition-colors',
              mobileTab === t.id ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400',
            )}
          >
            {mobileTab === t.id && <span className="absolute inset-x-5 top-0 h-0.5 bg-brand-600 dark:bg-brand-400" />}
            <t.icon size={20} strokeWidth={mobileTab === t.id ? 2 : 1.6} />
            {t.label}
          </button>
        ))}
      </nav>
      {chatOpen && (
        <div className="no-print anim-up fixed inset-0 z-50">
          <ChatPanel trip={trip} onClose={() => set({ chatOpen: false })} />
        </div>
      )}
      {dialogs}
    </div>
  );
}

/** 여행 중일 때: 오늘의 다음 일정 */
function TodayCard({ trip, weather }: { trip: Trip; weather: Record<string, DayWeather> }) {
  const d = dDay(trip.startDate, trip.endDate);
  const idx = diffDays(trip.startDate, today());
  const sch = useMemo(() => (d.state === 'ongoing' && trip.days[idx] ? computeDay(trip, trip.days[idx], idx) : null), [trip, d.state, idx]);
  if (d.state === 'upcoming') {
    const left = diffDays(today(), trip.startDate);
    const total = trip.days.reduce((s, x) => s + x.places.length, 0);
    // 함께 쓰기면 내 체크 기준
    const pack = progressOf(trip, useSync.getState().mode === 'shared' ? getMe().name : '');
    return (
      <div className="card flex items-center gap-4 px-4 py-3">
        <span className="display shrink-0 text-[28px] leading-none text-brand-600 dark:text-brand-400">D-{left}</span>
        <div className="min-w-0 flex-1 border-l border-slate-200 pl-4 text-sm dark:border-slate-800">
          <p className="font-semibold">{left <= 7 ? '곧 출발이에요. 준비물을 확인하세요' : '여행 준비 중'}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            장소 {total}곳 · 준비물 {pack.done}/{pack.total} · 예약 {trip.reservations.length}건
          </p>
        </div>
      </div>
    );
  }
  if (!sch) return null;
  const next = sch.stops.find((s) => !s.place.visited);
  const w = weather[today()];
  return (
    <div className="card overflow-hidden border-slate-900 dark:border-slate-200">
      <div className="flex items-center gap-2 bg-slate-900 px-4 py-2 text-white dark:bg-slate-100 dark:text-slate-900">
        <span className="text-sm font-bold">오늘 · {idx + 1}일차 {fmtDate(addDays(trip.startDate, idx))}</span>
        {w && (
          <span className="ml-auto text-sm">
            {weatherInfo(w.code)[0]} {Math.round(w.tmin)}°/{Math.round(w.tmax)}°
          </span>
        )}
      </div>
      {next ? (
        <div className="flex items-center gap-3 p-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300">
            <CategoryIcon category={next.place.category} size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">다음 일정 · {fmtMin(next.arrive)}</p>
            <p className="display truncate text-[17px]">{next.place.name}</p>
          </div>
          <a className="btn-primary py-2" href={gmapsDirUrl([next.place], next.place.modeToNext ?? trip.defaultMode)} target="_blank" rel="noreferrer">
            <ModeIcon mode={trip.defaultMode} size={15} /> 길찾기
          </a>
        </div>
      ) : (
        <p className="p-3 text-sm text-slate-500">{sch.stops.length ? '오늘 일정을 모두 마쳤어요' : '오늘은 일정이 없어요. 자유롭게 즐기세요!'}</p>
      )}
    </div>
  );
}

/** 인쇄 전용 화면 */
function PrintView({ trip }: { trip: Trip }) {
  return (
    <div className="print-only p-6 text-black">
      <h1 className="text-2xl font-extrabold">{trip.title}</h1>
      <p className="mb-4 text-sm">
        {fmtRange(trip.startDate, trip.endDate)} · {trip.destination.name} · {trip.travelers.join(', ')}
      </p>
      {trip.days.map((d, i) => {
        const sch = computeDay(trip, d, i);
        return (
          <div key={d.id} className="mb-4 break-inside-avoid">
            <h2 className="border-b border-black pb-1 text-lg font-bold">
              {i + 1}일차 · {fmtDate(addDays(trip.startDate, i))} {d.title && `· ${d.title}`}
            </h2>
            <table className="mt-1 w-full text-sm">
              <tbody>
                {sch.stops.map((s) => (
                  <tr key={s.place.id} className="align-top">
                    <td className="w-28 py-1 pr-2 font-mono">
                      {fmtMin(s.arrive)}–{fmtMin(s.depart)}
                    </td>
                    <td className="py-1">
                      <b>{s.place.name}</b>
                      {s.place.address && <span className="text-xs"> · {s.place.address}</span>}
                      {s.place.memo && <div className="text-xs">메모: {s.place.memo}</div>}
                      {s.leg && (
                        <div className="text-xs text-gray-600">
                          → {MODE_META[s.leg.mode].label} {Math.round(s.leg.durationSec / 60)}분
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {d.note && <p className="mt-1 text-xs">메모: {d.note}</p>}
          </div>
        );
      })}
      {trip.reservations.length > 0 && (
        <>
          <h2 className="mt-4 border-b border-black pb-1 text-lg font-bold">예약</h2>
          <ul className="mt-1 text-sm">
            {trip.reservations.map((r) => (
              <li key={r.id}>
                {r.title} {r.start?.replace('T', ' ')} {r.code && `(예약번호 ${r.code})`}
              </li>
            ))}
          </ul>
        </>
      )}
      {trip.notes && (
        <>
          <h2 className="mt-4 border-b border-black pb-1 text-lg font-bold">메모</h2>
          <p className="mt-1 whitespace-pre-wrap text-sm">{trip.notes}</p>
        </>
      )}
    </div>
  );
}
