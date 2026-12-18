import { freezeRates } from '../lib/money';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Modal, NumberInput, ModeIcon } from './ui';
import DestinationInput, { type PickedDestination } from './DestinationInput';
import { toast, useApp } from '../store';
import { createTrip, syncDays } from '../lib/trip';
import { addDays, CURRENCIES, currencyForCountry, diffDays, MODE_META, today } from '../lib/utils';
import { fetchRate } from '../lib/external';
import type { Destination, Trip, TravelMode } from '../types';
import { nav } from '../hooks/useHash';


export default function TripForm({ open, onClose, trip }: { open: boolean; onClose: () => void; trip?: Trip }) {
  const settings = useApp((s) => s.settings);
  const addTrip = useApp((s) => s.addTrip);
  const updateTrip = useApp((s) => s.updateTrip);

  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('✈️');
  const [dest, setDest] = useState<PickedDestination | null>(null);
  const [start, setStart] = useState(addDays(today(), 14));
  const [end, setEnd] = useState(addDays(today(), 16));
  const [travelers, setTravelers] = useState<string[]>(['나']);
  const [newName, setNewName] = useState('');
  const [currency, setCurrency] = useState('JPY');
  const [budget, setBudget] = useState<number | undefined>();
  const [mode, setMode] = useState<TravelMode>(settings.defaultMode);

  useEffect(() => {
    if (!open) return;
    if (trip) {
      setTitle(trip.title);
      setEmoji(trip.emoji || '✈️');
      setDest(trip.destination);
      setStart(trip.startDate);
      setEnd(trip.endDate);
      setTravelers(trip.travelers);
      setCurrency(trip.localCurrency);
      setBudget(trip.budget);
      setMode(trip.defaultMode);
    } else {
      setTitle('');
      setDest(null);
      setTravelers(['나']);
      setBudget(undefined);
      setMode(settings.defaultMode);
    }
  }, [open, trip, settings.defaultMode]);

  const nights = diffDays(start, end);

  const submit = () => {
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
    const finalTitle = title.trim() || `${dest.name} 여행`;
    if (trip) {
      updateTrip(trip.id, (t) => {
        t.title = finalTitle;
        t.emoji = emoji;
        t.destination = destination;
        if (dest.photoUrl) t.coverUrl = dest.photoUrl;
        t.startDate = start;
        t.endDate = end;
        t.travelers = travelers.length ? travelers : ['나'];
        if (t.localCurrency !== currency) {
          // 통화를 바꾸기 전에 기존 지출을 예전 환율로 고정해 둔다
          freezeRates(t);
          t.localCurrency = currency;
          t.rate = undefined;
          t.manualRate = false;
        }
        t.budget = budget;
        t.defaultMode = mode;
        syncDays(t);
      });
      toast('여행 정보를 수정했어요', 'success');
    } else {
      const t = createTrip({
        title: finalTitle,
        emoji,
        destination,
        startDate: start,
        endDate: end,
        travelers,
        localCurrency: currency,
        homeCurrency: settings.homeCurrency,
        budget,
        defaultMode: mode,
      });
      t.coverUrl = dest.photoUrl;
      addTrip(t);
      fetchRate(currency, settings.homeCurrency).then((r) => {
        if (r) useApp.getState().updateTrip(t.id, (x) => {
          x.rate = r;
          x.rateUpdatedAt = Date.now();
        }, { undoable: false });
      });
      nav(`/trip/${t.id}`);
    }
    onClose();
  };

  const addTraveler = () => {
    const n = newName.trim();
    if (!n || travelers.includes(n)) return;
    setTravelers([...travelers, n]);
    setNewName('');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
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
          <DestinationInput
            value={dest}
            autoFocus={!trip}
            onPick={(d) => {
              setDest(d);
              if (d.countryCode) setCurrency(currencyForCountry(d.countryCode));
            }}
          />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <label className="label">여행 이름</label>
            <input
              className="input"
              placeholder={dest ? `${dest.name} 여행` : '예: 오사카 먹방 여행'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">출발일</label>
            <input
              type="date"
              className="input"
              value={start}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                const len = diffDays(start, end);
                setStart(v);
                setEnd(addDays(v, Math.max(0, len)));
              }}
            />
          </div>
          <div>
            <label className="label">도착일 {nights >= 0 && <span className="text-slate-900 dark:text-slate-100">· {nights}박 {nights + 1}일</span>}</label>
            <input type="date" className="input" value={end} min={start} onChange={(e) => e.target.value && setEnd(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label">함께 가는 사람 (경비 정산에 사용)</label>
          <div className="flex flex-wrap items-center gap-1.5">
            {travelers.map((n) => (
              <span key={n} className="chip py-1">
                {n}
                {travelers.length > 1 && (
                  <button onClick={() => setTravelers(travelers.filter((x) => x !== n))} aria-label={`${n} 삭제`}>
                    <X size={13} />
                  </button>
                )}
              </span>
            ))}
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
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">총 예산 ({settings.homeCurrency}, 선택)</label>
            <NumberInput value={budget} onChange={setBudget} placeholder="예: 1500000" />
          </div>
        </div>
        <div>
          <label className="label">주로 이동하는 방법</label>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(MODE_META) as TravelMode[]).map((m) => (
              <button key={m} type="button" className={mode === m ? 'chip chip-on' : 'chip'} onClick={() => setMode(m)}>
                <ModeIcon mode={m} size={14} /> {MODE_META[m].label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
