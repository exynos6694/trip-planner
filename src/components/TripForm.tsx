import { useState } from 'react';
import { X } from 'lucide-react';
import { Modal, NumberInput, ModeIcon } from './ui';
import DestinationInput, { type PickedDestination } from './DestinationInput';
import { toast, useApp } from '../store';
import { createTrip, syncDays } from '../lib/trip';
import { addDays, CURRENCIES, currencyForCountry, diffDays, MODE_META, today } from '../lib/utils';
import { fetchRate } from '../lib/external';
import { freezeRates } from '../lib/money';
import { isChanged } from '../lib/patch';
import { expensesOf, firstTravelers, renamePeople } from '../lib/people';
import type { Destination, Settings, Trip, TravelMode } from '../types';
import { nav } from '../hooks/useHash';

interface Person {
  /** 여행에 이미 있던 이름 (새로 넣은 사람이면 없음) */
  from?: string;
  name: string;
}

interface Draft {
  title: string;
  dest: PickedDestination | null;
  start: string;
  end: string;
  people: Person[];
  currency: string;
  budget?: number;
  mode: TravelMode;
}

const draftOf = (trip: Trip | undefined, settings: Settings): Draft =>
  trip
    ? {
        title: trip.title,
        dest: trip.destination,
        start: trip.startDate,
        end: trip.endDate,
        people: trip.travelers.map((n) => ({ from: n, name: n })),
        currency: trip.localCurrency,
        budget: trip.budget,
        mode: trip.defaultMode,
      }
    : {
        title: '',
        dest: null,
        start: addDays(today(), 14),
        end: addDays(today(), 16),
        people: firstTravelers(1).map((name) => ({ name })),
        currency: 'JPY',
        mode: settings.defaultMode,
      };

export default function TripForm({ open, onClose, trip }: { open: boolean; onClose: () => void; trip?: Trip }) {
  // 열 때마다 새로 시작한다. 열어 둔 사이 친구가 여행을 고쳐도 쓰던 내용은 그대로다
  return open ? <Form trip={trip} onClose={onClose} /> : null;
}

function Form({ onClose, trip }: { onClose: () => void; trip?: Trip }) {
  const settings = useApp((s) => s.settings);
  const addTrip = useApp((s) => s.addTrip);
  const updateTrip = useApp((s) => s.updateTrip);

  const [before] = useState(() => draftOf(trip, settings));
  const [f, setF] = useState(before);
  const set = (patch: Partial<Draft>) => setF((x) => ({ ...x, ...patch }));
  const [newName, setNewName] = useState('');
  /** 이름을 고치는 중인 사람 */
  const [renaming, setRenaming] = useState<number | null>(null);

  const nights = diffDays(f.start, f.end);
  // 일정을 줄이면 사라지는 날에 있던 장소
  const lost = trip && nights >= 0 ? trip.days.slice(nights + 1).reduce((n, d) => n + d.places.length, 0) : 0;

  /** 이름 칸에 써 두고 아직 넣지 않은 사람까지 */
  const withNew = (): Person[] => {
    const n = newName.trim();
    return n && !f.people.some((p) => p.name === n) ? [...f.people, { name: n }] : f.people;
  };

  const submit = () => {
    const { dest, start, end } = f;
    if (!dest) return toast('목적지를 검색해서 선택해 주세요', 'error');
    if (nights < 0) return toast('종료일이 시작일보다 빨라요', 'error');
    if (nights > 60) return toast('최대 60일까지 만들 수 있어요', 'error');
    const destination: Destination = {
      name: dest.name,
      lat: dest.lat,
      lng: dest.lng,
      placeId: dest.placeId,
      address: dest.address,
      countryCode: dest.countryCode,
    };
    const people = withNew();
    const names = people.map((p) => p.name);
    const title = f.title.trim() || `${dest.name} 여행`;
    if (trip) {
      // 내가 고친 칸만 반영한다
      updateTrip(trip.id, (t) => {
        if (title !== before.title) t.title = title;
        if (isChanged(before.dest, dest)) {
          t.destination = destination;
          if (dest.photoUrl) t.coverUrl = dest.photoUrl;
        }
        if (isChanged(before.people, people)) {
          const kept = new Set(people.map((p) => p.from));
          const gone = before.people.map((p) => p.name).filter((n) => !kept.has(n));
          t.travelers = t.travelers.filter((n) => !gone.includes(n));
          renamePeople(t, Object.fromEntries(people.filter((p) => p.from && p.from !== p.name).map((p) => [p.from!, p.name])));
          for (const p of people) if (!p.from && !t.travelers.includes(p.name)) t.travelers.push(p.name);
          if (!t.travelers.length) t.travelers = firstTravelers(1);
        }
        if (f.currency !== before.currency && t.localCurrency !== f.currency) {
          // 통화를 바꾸기 전에 기존 지출을 예전 환율로 고정해 둔다
          freezeRates(t);
          t.localCurrency = f.currency;
          t.rate = undefined;
          t.manualRate = false;
        }
        if (f.budget !== before.budget) t.budget = f.budget;
        if (f.mode !== before.mode) t.defaultMode = f.mode;
        if (start !== before.start || end !== before.end) {
          t.startDate = start;
          t.endDate = end;
          syncDays(t);
        }
      });
      toast('여행 정보를 수정했어요', 'success');
    } else {
      const t = createTrip({
        title,
        emoji: '✈️',
        destination,
        startDate: start,
        endDate: end,
        travelers: names,
        localCurrency: f.currency,
        homeCurrency: settings.homeCurrency,
        budget: f.budget,
        defaultMode: f.mode,
      });
      t.coverUrl = dest.photoUrl;
      addTrip(t);
      fetchRate(f.currency, settings.homeCurrency).then((r) => {
        if (r)
          useApp.getState().updateTrip(
            t.id,
            (x) => {
              x.rate = r;
              x.rateUpdatedAt = Date.now();
            },
            { undoable: false },
          );
      });
      nav(`/trip/${t.id}`);
    }
    onClose();
  };

  const addTraveler = () => {
    set({ people: withNew() });
    setNewName('');
  };

  const removeTraveler = (p: Person) => {
    const n = p.from && trip ? expensesOf(trip, p.from).length : 0;
    if (n && !confirm(`${p.name} 님이 들어간 지출이 ${n}건 있어요. 일행에서 빼도 그 지출에는 이름이 남아 정산에 나와요. 뺄까요?\n(이름만 바꾸려면 이름을 눌러 고치세요)`)) return;
    set({ people: f.people.filter((x) => x !== p) });
  };

  const rename = (i: number, value: string) => {
    const name = value.trim();
    setRenaming(null);
    if (!name || f.people.some((p, j) => j !== i && p.name === name)) return;
    set({ people: f.people.map((p, j) => (j === i ? { ...p, name } : p)) });
  };

  return (
    <Modal
      open
      onClose={onClose}
      confirmClose={(isChanged(before, f) || !!newName.trim()) && (trip ? '고친 내용을 저장하지 않고 닫을까요?' : '쓰던 내용을 버리고 닫을까요?')}
      title={trip ? '여행 정보 수정' : '새 여행 만들기'}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn-primary" onClick={submit}>
            {trip ? '저장' : '만들기'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label">목적지</label>
          <DestinationInput value={f.dest} autoFocus={!trip} onPick={(d) => set({ dest: d, ...(d.countryCode ? { currency: currencyForCountry(d.countryCode) } : {}) })} />
        </div>
        <div>
          <label className="label">여행 이름</label>
          <input className="input" placeholder={f.dest ? `${f.dest.name} 여행` : '예: 오사카 먹방 여행'} value={f.title} onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">출발일</label>
            <input
              type="date"
              className="input"
              value={f.start}
              onChange={(e) => {
                const v = e.target.value;
                if (v) set({ start: v, end: addDays(v, Math.max(0, nights)) });
              }}
            />
          </div>
          <div>
            <label className="label">
              도착일{' '}
              {nights >= 0 && (
                <span className="text-slate-900 dark:text-slate-100">
                  · {nights}박 {nights + 1}일
                </span>
              )}
            </label>
            <input type="date" className="input" value={f.end} min={f.start} onChange={(e) => e.target.value && set({ end: e.target.value })} />
          </div>
          {lost > 0 && (
            <p className="col-span-2 text-xs text-amber-700 dark:text-amber-300">
              일정이 {nights + 1}일로 줄어서, 사라지는 날의 장소 {lost}곳은 '가고 싶은 곳'으로 옮겨져요.
            </p>
          )}
        </div>
        <div>
          <label className="label">함께 가는 사람 (경비 정산에 사용{trip ? ', 이름을 누르면 바꿀 수 있어요' : ''})</label>
          <div className="flex flex-wrap items-center gap-1.5">
            {f.people.map((p, i) =>
              renaming === i ? (
                <input
                  key={i}
                  autoFocus
                  className="input w-28 py-1"
                  aria-label="이름 바꾸기"
                  defaultValue={p.name}
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => rename(i, e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
                />
              ) : (
                <span key={i} className="chip py-1">
                  <button onClick={() => setRenaming(i)} title="이름 바꾸기">
                    {p.name}
                  </button>
                  {f.people.length > 1 && (
                    <button onClick={() => removeTraveler(p)} aria-label={`${p.name} 삭제`}>
                      <X size={13} />
                    </button>
                  )}
                </span>
              ),
            )}
            <input
              className="input w-28 py-1"
              placeholder="이름 추가"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addTraveler();
                }
              }}
              onBlur={addTraveler}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">현지 통화</label>
            <select className="input" value={f.currency} onChange={(e) => set({ currency: e.target.value })}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">총 예산 ({trip?.homeCurrency ?? settings.homeCurrency}, 선택)</label>
            <NumberInput value={f.budget} onChange={(budget) => set({ budget })} placeholder="예: 1500000" />
          </div>
        </div>
        <div>
          <label className="label">주로 이동하는 방법</label>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(MODE_META) as TravelMode[]).map((m) => (
              <button key={m} type="button" className={f.mode === m ? 'chip chip-on' : 'chip'} onClick={() => set({ mode: m })}>
                <ModeIcon mode={m} size={14} /> {MODE_META[m].label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
