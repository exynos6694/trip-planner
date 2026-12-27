import { useMemo, useState } from 'react';
import { Check, CheckCheck, CheckCircle2, Copy, Download, Languages, LocateFixed, Map as MapIcon, Plus, SkipForward, Ticket, TriangleAlert, Wallet, WifiOff } from 'lucide-react';
import type { Place, Trip } from '../types';
import { openExpense, toast, useApp, useUI } from '../store';
import { useNow, useOnline } from '../hooks/useOnline';
import { movePlace, updatePlace } from '../lib/actions';
import { progressOf } from '../lib/checklist';
import { newExpense, passesToday } from '../lib/expense';
import { weatherInfo, type DayWeather } from '../lib/external';
import { haversine } from '../lib/geo';
import { getMe } from '../lib/me';
import { expenseHome } from '../lib/money';
import { offlineStale, useOfflineMap } from '../lib/offlineMap';
import { computeDay, noteKey } from '../lib/schedule';
import { useSync } from '../lib/sync';
import { quickLocalName } from '../lib/tabelog';
import { catchUp, nowStatus, spentToday, todayReservations } from '../lib/today';
import { addDays, copyText, dDay, diffDays, fmtDate, fmtDistance, fmtDuration, fmtMin, fmtMoney, gmapsDirUrl, isJapan, josa, MODE_META, RESERVATION_META, today, clsx } from '../lib/utils';
import { findPlace } from '../lib/trip';
import { todayHours } from './PlaceCard';
import ReceiptButton from './ReceiptButton';
import { CategoryIcon, Modal, ModeIcon, ReservationIcon } from './ui';

interface Props {
  trip: Trip;
  weather: Record<string, DayWeather>;
  onShowOnMap: (p: Place) => void;
  onOpenBudget: () => void;
}

/** 여행 전: 출발까지 남은 날 / 여행 중: 지금 할 일·오늘 남은 일정·오늘 예약 */
export default function TravelNow({ trip, weather, onShowOnMap, onOpenBudget }: Props) {
  const now = useNow();
  const d = dDay(trip.startDate, trip.endDate);
  if (d.state === 'upcoming') return <Upcoming trip={trip} />;
  if (d.state !== 'ongoing') return null;
  return <Ongoing trip={trip} weather={weather} onShowOnMap={onShowOnMap} onOpenBudget={onOpenBudget} now={now} />;
}

function Upcoming({ trip }: { trip: Trip }) {
  const left = diffDays(today(), trip.startDate);
  const total = trip.days.reduce((s, x) => s + x.places.length, 0);
  // 함께 쓰기면 내 체크 기준
  const pack = progressOf(trip, useSync.getState().mode === 'shared' ? getMe().name : '');
  const saved = useOfflineMap((s) => !!s.meta[trip.id]);
  return (
    <div className="card flex items-center gap-4 px-4 py-3">
      <span className="display shrink-0 text-[28px] leading-none text-brand-600 dark:text-brand-400">D-{left}</span>
      <div className="min-w-0 flex-1 border-l border-slate-200 pl-4 text-sm dark:border-slate-800">
        <p className="font-semibold">{left <= 7 ? '곧 출발이에요. 준비물을 확인하세요' : '여행 준비 중'}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          장소 {total}곳 · 준비물 {pack.done}/{pack.total} · 예약 {trip.reservations.length}건
        </p>
        {left <= 7 && !saved && total > 0 && (
          <button className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-brand-600 underline-offset-2 hover:underline dark:text-brand-400" onClick={() => useOfflineMap.setState({ open: true })}>
            <Download size={13} /> 오프라인 지도 미리 받아 두기
          </button>
        )}
      </div>
    </div>
  );
}

function Ongoing({ trip, weather, onShowOnMap, onOpenBudget, now }: Props & { now: Date }) {
  const online = useOnline();
  const myLocation = useUI((s) => s.myLocation);
  const offlineMeta = useOfflineMap((s) => s.meta[trip.id]);
  const [showLocal, setShowLocal] = useState<Place | null>(null);
  const [locating, setLocating] = useState(false);
  const date = today();
  const idx = Math.min(trip.days.length - 1, diffDays(trip.startDate, date));
  const day = trip.days[idx];
  const sch = useMemo(() => (day ? computeDay(trip, day, idx) : null), [trip, day, idx]);
  const reservations = useMemo(() => todayReservations(trip, date), [trip, date]);
  const stale = useMemo(() => offlineStale(trip, offlineMeta), [trip, offlineMeta]);
  if (!sch) return null;

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const st = nowStatus(sch, nowMin);
  const behind = st.kind === 'late' ? catchUp(sch, nowMin) : null;
  const passes = passesToday(trip, idx);
  const spent = spentToday(trip, date);
  const w = weather[date];
  const visited = sch.stops.filter((s) => s.place.visited).length;
  const current = st.kind === 'before' || st.kind === 'at' || st.kind === 'late' ? st : null;
  const place = current?.stop.place;
  // 이 장소로 오는 구간 (앞 장소 → 이 장소)
  const legIn = current && current.index > 0 ? sch.stops[current.index - 1].leg : undefined;
  // 산 패스로 타는 구간인지 (패스 창에서 체크를 끈 구간은 뺀다)
  const legPass =
    current && legIn?.mode === 'TRANSIT' ? passes.find(({ pass }) => !pass.skip?.[noteKey(sch.stops[current.index - 1].place, current.stop.place)]) : undefined;
  const rest = current ? sch.stops.slice(current.index + 1) : [];
  const hours = place ? todayHours(place, date) : null;
  const far = place && myLocation ? haversine(myLocation, place) : null;

  const locate = () => {
    if (!navigator.geolocation) return toast('이 기기는 위치를 지원하지 않아요', 'error');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        useUI.getState().set({ myLocation: { lat: pos.coords.latitude, lng: pos.coords.longitude } });
      },
      (err) => {
        setLocating(false);
        toast(err.code === 1 ? '위치 권한이 거부됐어요' : '현재 위치를 가져오지 못했어요', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const markVisited = (p: Place) => {
    updatePlace(trip.id, p.id, { visited: true });
    toast(`'${p.name}' 다녀왔어요`, 'success', { label: '되돌리기', run: () => updatePlace(trip.id, p.id, { visited: false }) });
  };

  const undo = () => useApp.getState().undo(trip.id);
  const markMissed = () => {
    if (!behind) return;
    const ids = behind.missed.map((s) => s.place.id);
    useApp.getState().updateTrip(trip.id, (t) => {
      for (const id of ids) {
        const f = findPlace(t, id);
        if (f) f.place.visited = true;
      }
    });
    toast(`${ids.length}곳을 다녀온 걸로 표시했어요`, 'success', { label: '되돌리기', run: undo });
  };
  const skip = (p: Place) => {
    movePlace(trip.id, p.id, -1);
    toast(`'${p.name}'${josa(p.name, '을/를')} 가고 싶은 곳으로 옮겼어요`, 'info', { label: '되돌리기', run: undo });
  };

  const headline =
    current?.kind === 'before'
      ? `다음 일정 · ${fmtMin(current.stop.arrive)} 도착 예정 · ${fmtDuration(current.minutes)} 뒤`
      : current?.kind === 'at'
        ? `지금 일정 · ${fmtMin(current.stop.depart)}까지 · ${fmtDuration(current.minutes)} 남음`
        : current
          ? `지금 일정 · 예정(${fmtMin(current.stop.depart)})보다 ${fmtDuration(current.minutes)} 지났어요`
          : '';

  return (
    <div className="card overflow-hidden border-slate-900 dark:border-slate-200" data-testid="travel-now">
      <div className="flex items-center gap-2 bg-slate-900 px-4 py-2 text-white dark:bg-slate-100 dark:text-slate-900">
        <span className="text-sm font-bold">
          오늘 · {idx + 1}일차 {fmtDate(addDays(trip.startDate, idx))}
        </span>
        {!online && (
          <span className="badge bg-amber-400 text-slate-900" title="인터넷 없이 기기에 저장된 일정을 보는 중이에요">
            <WifiOff size={11} /> 오프라인
          </span>
        )}
        <span className="ml-auto text-sm">
          {w && (
            <>
              {weatherInfo(w.code)[0]} {Math.round(w.tmin)}°/{Math.round(w.tmax)}°
              {w.rain != null && w.rain >= 40 && <span className="ml-1 opacity-80">☂ {w.rain}%</span>}
            </>
          )}
        </span>
      </div>

      {sch.stops.length > 0 && (
        <div className="flex items-center gap-2 px-4 pt-3">
          <div className="flex flex-1 gap-1">
            {sch.stops.map((s, i) => (
              <span
                key={s.place.id}
                className={clsx('h-1.5 flex-1 rounded-full', s.place.visited ? 'bg-slate-900 dark:bg-slate-100' : current?.index === i ? 'bg-brand-500' : 'bg-slate-200 dark:bg-slate-700')}
              />
            ))}
          </div>
          <span className="shrink-0 text-[11px] font-semibold text-slate-500">
            {visited}/{sch.stops.length}곳
          </span>
        </div>
      )}

      {passes.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 pt-2 text-xs text-slate-600 dark:text-slate-300">
          {passes.map(({ pass, nth, of }) => (
            <span key={pass.id} className="flex items-center gap-1">
              <Ticket size={13} className="shrink-0 text-slate-400" /> <b className="font-semibold">{pass.name || '교통패스'}</b> {of > 1 ? `${of}일 중 ${nth}일째` : '오늘 하루'}
            </span>
          ))}
        </p>
      )}

      {current && place ? (
        <div className="p-4 pt-3">
          <p className={clsx('text-xs font-semibold', current.kind === 'late' ? 'text-amber-700 dark:text-amber-300' : 'text-brand-600 dark:text-brand-400')}>{headline}</p>
          <div className="mt-1.5 flex items-start gap-3">
            <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <CategoryIcon category={place.category} size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="display text-[20px] leading-tight">{place.name}</p>
              <p className="mt-1 text-xs text-slate-500">
                {[`${fmtMin(current.stop.arrive)}–${fmtMin(current.stop.depart)}`, hours && `영업 ${hours.replace(/^[^:]+:\s*/, '')}`, far != null && `여기서 ${fmtDistance(far)}`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {place.memo && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-300">메모: {place.memo}</p>}
            </div>
          </div>
          {legIn && (
            <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-slate-100 px-2.5 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <ModeIcon mode={legIn.mode} size={14} className="mt-0.5 shrink-0" />
              <span>
                <b>{sch.stops[current.index - 1].place.name}</b>에서 {MODE_META[legIn.mode].label} {fmtDuration(legIn.durationSec / 60)}
                {legIn.source !== 'ai' && legIn.distanceM > 0 && ` · ${fmtDistance(legIn.distanceM)}`}
                {legIn.note?.text && <span className="mt-0.5 block text-violet-700 dark:text-violet-300">{legIn.note.text}</span>}
                {legPass && <span className="mt-0.5 block font-semibold">{legPass.pass.name || '교통패스'}{josa(legPass.pass.name || '교통패스', '으로/로')} 타요</span>}
              </span>
            </p>
          )}
          {current.stop.warnings.map((x) => (
            <p key={x} className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <TriangleAlert size={13} className="shrink-0" /> {x}
            </p>
          ))}
          {behind && (
            <button
              className="mt-2.5 flex w-full items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-xs text-amber-900 hover:border-amber-500 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              onClick={markMissed}
            >
              <CheckCheck size={16} className="shrink-0" />
              <span>
                지난 {behind.missed.length}곳을 <b>다녀온 걸로 표시</b>
                {behind.stop ? `하고 '${behind.stop.place.name}'${josa(behind.stop.place.name, '으로/로')} 넘어가기` : '하고 오늘 일정 마치기'}
              </span>
            </button>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a className="btn-primary" href={gmapsDirUrl([place], legIn?.mode ?? trip.defaultMode)} target="_blank" rel="noreferrer">
              <ModeIcon mode={legIn?.mode ?? trip.defaultMode} size={15} /> 길찾기
            </a>
            <button className="btn-accent" onClick={() => markVisited(place)}>
              <Check size={16} /> 다녀왔어요
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button className="chip text-xs" onClick={() => onShowOnMap(place)}>
              <MapIcon size={13} /> 지도에서 보기
            </button>
            <button className="chip text-xs" onClick={locate} disabled={locating}>
              <LocateFixed size={13} /> {locating ? '위치 찾는 중…' : far != null ? '거리 새로 재기' : '여기서 얼마나?'}
            </button>
            {(quickLocalName(place) || place.address) && (
              <button className="chip text-xs" onClick={() => setShowLocal(place)}>
                <Languages size={13} /> 현지어로 보여주기
              </button>
            )}
            <button className="chip text-xs" onClick={() => skip(place)} title="오늘은 안 가고 가고 싶은 곳으로 옮겨 둬요">
              <SkipForward size={13} /> 건너뛰기
            </button>
          </div>
        </div>
      ) : (
        <p className="p-4 text-sm text-slate-500">{st.kind === 'done' ? '오늘 일정을 모두 마쳤어요. 수고했어요!' : '오늘은 일정이 없어요. 자유롭게 즐기세요!'}</p>
      )}

      <div className="flex items-center gap-1.5 border-t border-slate-100 px-4 py-2 dark:border-slate-800">
        <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-slate-500" onClick={onOpenBudget}>
          <Wallet size={14} className="shrink-0" />
          <span className="truncate">
            오늘 쓴 돈 <b className="text-slate-800 dark:text-slate-100">{fmtMoney(spent.reduce((n, e) => n + expenseHome(trip, e), 0), trip.homeCurrency)}</b>
          </span>
        </button>
        <ReceiptButton trip={trip} className="chip shrink-0 text-xs" />
        <button className="chip shrink-0 text-xs" onClick={() => openExpense(newExpense(trip))}>
          <Plus size={13} /> 지출 적기
        </button>
      </div>

      {rest.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-2.5 dark:border-slate-800">
          <p className="eyebrow mb-1">이후 일정</p>
          <ul>
            {rest.map((s) => (
              <li key={s.place.id}>
                <button className="flex w-full items-center gap-2 py-1 text-left text-sm" onClick={() => onShowOnMap(s.place)}>
                  <span className="w-11 shrink-0 font-mono text-xs text-slate-500">{fmtMin(s.arrive)}</span>
                  <CategoryIcon category={s.place.category} size={13} className="shrink-0 text-slate-400" />
                  <span className={clsx('min-w-0 flex-1 truncate', s.place.visited && 'text-slate-400 line-through')}>{s.place.name}</span>
                  {s.warnings.length > 0 && <TriangleAlert size={13} className="shrink-0 text-amber-600" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {reservations.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-2.5 dark:border-slate-800">
          <p className="eyebrow mb-1">오늘 예약</p>
          <ul className="space-y-1.5">
            {reservations.map(({ r, when }) => (
              <li key={r.id} className="flex items-center gap-2 text-sm">
                <ReservationIcon kind={r.kind} size={14} className="shrink-0 text-slate-500" />
                <div className="min-w-0 flex-1">
                  <p className="truncate">
                    <span className="font-semibold">{r.title || RESERVATION_META[r.kind].label}</span> <span className="text-xs text-slate-500">{when}</span>
                  </p>
                  {r.address && <p className="truncate text-xs text-slate-500">{r.address}</p>}
                </div>
                {r.code && (
                  <button
                    className="chip shrink-0 px-2 py-0.5 font-mono text-xs"
                    title="예약번호 복사"
                    onClick={() => void copyText(r.code!).then((ok) => toast(ok ? '예약번호를 복사했어요' : '복사하지 못했어요', ok ? 'success' : 'error'))}
                  >
                    {r.code} <Copy size={11} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <button
        className="flex w-full items-center gap-1.5 border-t border-slate-100 px-4 py-2 text-left text-xs text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
        onClick={() => useOfflineMap.setState({ open: true })}
      >
        {offlineMeta && !stale ? (
          <>
            <CheckCircle2 size={13} className="text-emerald-600" /> 오프라인 지도가 이 기기에 저장돼 있어요
          </>
        ) : (
          <>
            <Download size={13} /> {offlineMeta ? '일정이 바뀌었어요. 오프라인 지도 다시 받기' : '인터넷이 끊겨도 보이게 오프라인 지도 받아 두기'}
          </>
        )}
      </button>

      <Modal open={!!showLocal} onClose={() => setShowLocal(null)} title="현지어로 보여주기">
        {showLocal && (
          <div className="space-y-3 py-2 text-center">
            {isJapan(trip.destination.countryCode, showLocal.address) && <p className="text-lg text-slate-500">ここへ行きたいです</p>}
            <p className="display break-words text-[34px] leading-tight">{quickLocalName(showLocal) ?? showLocal.name}</p>
            {quickLocalName(showLocal) && quickLocalName(showLocal) !== showLocal.name && <p className="text-sm text-slate-500">{showLocal.name}</p>}
            {showLocal.address && <p className="break-words text-lg">{showLocal.address}</p>}
            {showLocal.phone && (
              <a className="block text-lg font-semibold text-brand-600 dark:text-brand-400" href={`tel:${showLocal.phone.replace(/[^\d+]/g, '')}`}>
                {showLocal.phone}
              </a>
            )}
            <p className="text-xs text-slate-400">택시 기사나 길을 묻는 사람에게 이 화면을 보여 주세요.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
