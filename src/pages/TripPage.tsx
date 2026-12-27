import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Download,
} from 'lucide-react';
import { SyncBadge, askDelete } from '../components/SharedUI';
import type { Place, Trip } from '../types';
import { googleEnabledOf, toast, useApp, useMaps, useTrip, useUI, type MobileTab } from '../store';
import { useIsDesktop } from '../hooks/useMedia';
import { useBackClose } from '../hooks/useBackClose';
import { nav } from '../hooks/useHash';
import { useToday } from '../hooks/useOnline';
import { useStable } from '../hooks/useStable';
import { useLegComputer } from '../lib/useLegs';
import { fetchWeather, type DayWeather } from '../lib/external';
import { computeDay } from '../lib/schedule';
import { showLinks } from '../lib/placeLink';
import { cloneTrip } from '../lib/trip';
import { addDays, dDay, diffDays, fmtDate, fmtMin, fmtRange, MODE_META, clsx } from '../lib/utils';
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
import TravelNow from '../components/TravelNow';
import OfflineMapDialog from '../components/OfflineMapDialog';
import ExpenseDialog from '../components/ExpenseDialog';
import { useOfflineMap } from '../lib/offlineMap';
import { useSync } from '../lib/sync';
import { Menu, Empty, Spinner } from '../components/ui';

type DeskTab = Exclude<MobileTab, 'map'>;

const TABS: { id: MobileTab; label: string; icon: typeof CalendarDays }[] = [
  { id: 'plan', label: '일정', icon: CalendarDays },
  { id: 'map', label: '지도', icon: MapIcon },
  { id: 'budget', label: '경비', icon: Wallet },
  { id: 'check', label: '준비물', icon: ListChecks },
  { id: 'more', label: '예약·메모', icon: Ticket },
];

export default function TripPage({ id }: { id: string }) {
  const trip = useTrip(id);
  const shared = useSync((s) => s.mode === 'shared');
  // 링크로 바로 들어왔으면 서버에서 일정을 받을 때까지 기다린다
  const loading = useSync((s) => s.mode === 'checking' || (s.mode === 'shared' && !s.joined && !s.joinError));
  if (trip) return <TripView key={trip.id} trip={trip} />;
  return (
    <div className="grid h-dvh place-items-center">
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> 일정을 불러오는 중…
        </p>
      ) : (
        <Empty
          icon={<Compass size={28} strokeWidth={1.4} />}
          title="여행을 찾을 수 없어요"
          desc={shared ? "누군가 지웠을 수 있어요. 30일 안에는 설정의 '지운 여행'에서 되살릴 수 있어요." : undefined}
          action={
            <button className="btn-primary" onClick={() => nav('/')}>
              홈으로
            </button>
          }
        />
      )}
    </div>
  );
}

/** 탭마다 보던 자리를 기억했다가 돌아오면 그 자리를 보여준다 */
const useTabScroll = (tab: string) => {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef<Record<string, number>>({});
  const shown = useRef('');
  useLayoutEffect(() => {
    const first = !shown.current;
    shown.current = tab;
    // 처음 열 때는 이미 맨 위다. 여기서 자리를 읽고 쓰면 화면 배치를 한 번 더 계산하느라 느려진다
    if (!first && ref.current) ref.current.scrollTop = seen.current[tab] ?? 0;
  }, [tab]);
  return {
    ref,
    onScroll: () => {
      if (ref.current) seen.current[shown.current] = ref.current.scrollTop;
    },
    toTop: () => ref.current?.scrollTo({ top: 0, behavior: 'smooth' }),
  };
};

function TripView({ trip }: { trip: Trip }) {
  const isDesktop = useIsDesktop();
  const mapsStatus = useMaps((s) => s.status);
  const wantGoogle = useApp((s) => googleEnabledOf(s.settings));
  const undo = useApp((s) => s.undo);
  const canUndo = useApp((s) => s.past.some((p) => p.tripId === trip.id));
  const addTrip = useApp((s) => s.addTrip);
  const updateTrip = useApp((s) => s.updateTrip);
  // 필요한 값만 골라 듣는다. 통째로 들으면 알림 하나에도 화면 전체를 다시 그린다
  const mobileTab = useUI((s) => s.mobileTab);
  const chatOpen = useUI((s) => s.chatOpen);
  const expense = useUI((s) => s.expense);
  const set = useUI((s) => s.set);
  const [deskTab, setDeskTab] = useState<DeskTab>('plan');
  const scroll = useTabScroll(isDesktop ? deskTab : mobileTab);
  const [shareOpen, setShareOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [weather, setWeather] = useState<Record<string, DayWeather>>({});

  // 구글을 쓰기로 했으면 구글이 뜰 때까지 기다렸다가 계산 (실패하면 무료 경로로)
  useLegComputer(trip, mapsStatus === 'ready', !wantGoogle || mapsStatus === 'ready' || mapsStatus === 'error');

  // 휴대폰 뒤로가기: 다른 탭에서는 일정 탭으로, AI 비서가 화면을 덮고 있으면 그것부터 닫는다
  useBackClose(!isDesktop && mobileTab !== 'plan', () => set({ mobileTab: 'plan' }));
  useBackClose(!isDesktop && chatOpen, () => set({ chatOpen: false }));

  // 여행 중에는 오늘이 골라져 있게 한다. 앱을 켜 둔 채 다음 날이 되어도 따라간다
  const date = useToday();
  useEffect(() => {
    const ongoing = dDay(trip.startDate, trip.endDate).state === 'ongoing';
    set({ selectedDay: ongoing ? Math.min(trip.days.length - 1, diffDays(trip.startDate, date)) : null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, date]);

  // 여행 열 때 화면 상태 초기화
  useEffect(() => {
    set({
      selectedPlaceId: null,
      preview: null,
      nearby: [],
      chatOpen: false,
      mobileTab: 'plan',
      // 다른 여행에서 남은 지도 초점이 새 여행 지도를 엉뚱한 곳으로 옮기지 않게
      focus: null,
      expense: null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  // 구글 지도 앱에서 '공유'로 보낸 링크 (안드로이드)
  useEffect(() => {
    const text = useUI.getState().incoming;
    if (!text) return;
    set({ incoming: null });
    toast('구글 지도 링크를 여는 중…');
    showLinks(text, trip.destination, trip.destination.name)
      .then(() => set({ mobileTab: 'map' }))
      .catch((e: Error) => toast(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  useEffect(() => {
    document.title = `${trip.title} · 여행 플래너`;
    return () => {
      document.title = '여행 플래너';
    };
  }, [trip.title]);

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

  const showOnMap = useStable((p: Place) => {
    const di = trip.days.findIndex((d) => d.places.some((x) => x.id === p.id));
    set({ selectedPlaceId: p.id, preview: null, ...(di >= 0 ? { selectedDay: di } : {}), ...(isDesktop ? {} : { mobileTab: 'map' as MobileTab }) });
    useUI.getState().focusOn(p.lat, p.lng, 15);
  });

  const print = () => window.print();

  const openTab = (tab: MobileTab) => {
    // 아이폰은 다른 버튼을 눌러도 입력칸에 머무른다. 먼저 빠져나와 쓰던 메모를 저장한다
    (document.activeElement as HTMLElement | null)?.blur?.();
    // 보고 있는 탭을 다시 누르면 맨 위로
    if (tab === (isDesktop ? deskTab : mobileTab)) return scroll.toTop();
    if (isDesktop) setDeskTab(tab as DeskTab);
    else set({ mobileTab: tab });
  };

  const header = (
    <header className="safe-top border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-0.5 px-2 py-2">
        <button className="icon-btn" onClick={() => nav('/')} aria-label="뒤로">
          <ArrowLeft size={20} />
        </button>
        <button className="min-w-0 flex-1 px-1 text-left" onClick={() => setEditOpen(true)} title="여행 정보 수정">
          <p className="display truncate text-[17px] leading-tight">{trip.title}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            <span className="font-semibold text-brand-600 dark:text-brand-400">{dDay(trip.startDate, trip.endDate).label}</span> · {fmtRange(trip.startDate, trip.endDate)} · {trip.destination.name}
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
            { label: '오프라인 지도', icon: <Download size={15} />, onClick: () => useOfflineMap.setState({ open: true }) },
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
                if (askDelete(trip)) nav('/');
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
        <PlaceSearch bias={trip.destination} nearName={trip.destination.name} onPicked={() => set({ mobileTab: 'map' })} />
      )}
      <TravelNow trip={trip} weather={weather} onShowOnMap={showOnMap} onOpenBudget={() => openTab('budget')} />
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
      <OfflineMapDialog trip={trip} />
      <ExpenseDialog trip={trip} value={expense} onClose={() => set({ expense: null })} />
      {createPortal(<PrintView trip={trip} />, document.body)}
    </>
  );

  if (isDesktop) {
    return (
      <div className="no-print relative flex h-dvh overflow-hidden">
        <aside className="flex w-[440px] shrink-0 flex-col border-r border-slate-200 bg-slate-50 xl:w-[500px] dark:border-slate-800 dark:bg-slate-950">
          {header}
          <nav className="flex gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
            {TABS.filter((t) => t.id !== 'map').map((t) => (
              <button
                key={t.id}
                onClick={() => openTab(t.id)}
                className={clsx(
                  '-mb-px border-b-2 py-2.5 text-sm font-semibold transition-colors',
                  deskTab === t.id ? 'border-slate-900 text-slate-900 dark:border-slate-100 dark:text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
                )}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div ref={scroll.ref} onScroll={scroll.onScroll} className="scroll-thin flex-1 overflow-y-auto p-3">
            {tabContent(deskTab)}
          </div>
        </aside>
        <main className="relative flex-1">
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
          <div className="anim-fade absolute inset-y-0 right-0 z-40 w-[420px] border-l border-slate-200 shadow-2xl dark:border-slate-800">
            <ChatPanel trip={trip} onClose={() => set({ chatOpen: false })} />
          </div>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div className="no-print flex h-dvh flex-col overflow-hidden">
      {header}
      <div
        ref={scroll.ref}
        onScroll={scroll.onScroll}
        className={clsx('relative flex-1', mobileTab === 'map' ? 'overflow-hidden' : 'scroll-thin overflow-y-auto px-3 pb-24 pt-3')}
      >
        {mobileTab === 'map' ? <MapView trip={trip} className="h-full w-full" /> : tabContent(mobileTab as DeskTab)}
      </div>
      {mobileTab !== 'map' && (
        <button
          className="fixed bottom-[72px] right-4 z-30 flex h-11 items-center gap-1.5 rounded-full bg-slate-900 pl-3.5 pr-4 text-sm font-semibold text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
          onClick={() => set({ chatOpen: true })}
          aria-label="AI 비서"
        >
          <MessageCircle size={17} /> AI 비서
        </button>
      )}
      <nav className="safe-bottom z-30 grid grid-cols-5 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => openTab(t.id)}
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
        <div className="anim-up fixed inset-0 z-50">
          <ChatPanel trip={trip} onClose={() => set({ chatOpen: false })} />
        </div>
      )}
      {dialogs}
    </div>
  );
}

/** 인쇄 전용 화면. 화면 높이에 갇힌 앱 화면 밖(body)에 두어야 여러 쪽으로 나뉘어 인쇄된다 */
const PrintView = memo(function PrintView({ trip }: { trip: Trip }) {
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
                          → {MODE_META[s.leg.mode].label} {Math.round(s.leg.durationSec / 60)}분{s.leg.note?.text && ` · ${s.leg.note.text}`}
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
});
