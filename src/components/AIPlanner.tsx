import { useEffect, useRef, useState } from 'react';
import { PenLine } from 'lucide-react';
import { Modal, Spinner } from './ui';
import DestinationInput, { type PickedDestination } from './DestinationInput';
import { toast, useApp, useUI } from '../store';
import { aiConfigured, extractJSON, runAI } from '../lib/ai';
import { plannerPrompt, resolveMany, type AIItinerary } from '../lib/prompts';
import { absorbMoves } from '../lib/moves';
import { firstTravelers } from '../lib/people';
import { createTrip, newDay } from '../lib/trip';
import { addDays, currencyForCountry, diffDays, today, uid } from '../lib/utils';
import type { Trip } from '../types';
import { nav } from '../hooks/useHash';
import { fetchRate } from '../lib/external';

const STYLES = ['맛집 탐방', '유명 관광지', '쇼핑', '자연·풍경', '카페', '역사·문화', '액티비티', '휴양·힐링', '야경', '아이와 함께', '사진 명소', '현지인처럼'];
const PACES = ['여유롭게', '적당히', '빡빡하게'];
const BUDGETS = ['가성비', '보통', '여유', '럭셔리'];

export default function AIPlanner({ open, onClose, trip }: { open: boolean; onClose: () => void; trip?: Trip }) {
  const settings = useApp((s) => s.settings);
  const addTrip = useApp((s) => s.addTrip);
  const updateTrip = useApp((s) => s.updateTrip);

  const [dest, setDest] = useState<PickedDestination | null>(null);
  const [start, setStart] = useState(addDays(today(), 14));
  const [end, setEnd] = useState(addDays(today(), 16));
  const [people, setPeople] = useState(2);
  const [styles, setStyles] = useState<string[]>(['맛집 탐방', '유명 관광지']);
  const [pace, setPace] = useState('적당히');
  const [budget, setBudget] = useState('보통');
  const [extra, setExtra] = useState('');
  const [hotel, setHotel] = useState('');
  const [applyMode, setApplyMode] = useState<'empty' | 'replace'>('empty');

  const [phase, setPhase] = useState<'form' | 'gen' | 'resolve'>('form');
  const [chars, setChars] = useState(0);
  const [preview, setPreview] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhase('form');
    if (trip) {
      setDest({ ...trip.destination });
      setStart(trip.startDate);
      setEnd(trip.endDate);
      setPeople(trip.travelers.length);
      const hotelPlace = [...trip.days.flatMap((d) => d.places), ...trip.wishlist].find((p) => p.category === 'hotel');
      setHotel(hotelPlace?.name ?? '');
      setApplyMode(trip.days.some((d) => d.places.length) ? 'empty' : 'replace');
    }
    // 열 때 한 번만 채운다. 일정을 짜는 사이 친구가 여행을 고쳐도 처음으로 돌아가지 않게
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trip?.id]);

  const close = () => {
    abortRef.current?.abort();
    onClose();
  };

  const generate = async () => {
    if (!aiConfigured(settings)) {
      toast('설정에서 AI API 키를 먼저 입력해 주세요', 'error');
      nav('/settings');
      return;
    }
    if (!dest) return toast('목적지를 선택해 주세요', 'error');
    const n = diffDays(start, end) + 1;
    if (n < 1 || n > 30) return toast('1~30일 사이로 정해 주세요', 'error');
    const currency = trip?.localCurrency ?? currencyForCountry(dest.countryCode);
    const { system, user } = plannerPrompt({
      destination: `${dest.name}${dest.address ? ` (${dest.address})` : ''}`,
      startDate: start,
      endDate: end,
      travelers: people,
      styles,
      pace,
      budget,
      extra:
        trip && applyMode === 'empty'
          ? `${extra}\n이미 확정된 일정(그대로 두고, 같은 장소는 다시 넣지 말 것): ${trip.days
              .map((d, i) => (d.places.length ? `${i + 1}일차 ${d.places.map((p) => p.name).join(', ')}` : ''))
              .filter(Boolean)
              .join(' / ')}`
          : extra,
      currency,
      hotel,
    });
    const ac = new AbortController();
    abortRef.current = ac;
    setPhase('gen');
    setChars(0);
    setPreview('');
    try {
      const text = await runAI(settings, {
        system,
        messages: [{ role: 'user', content: user }],
        json: true,
        signal: ac.signal,
        onText: (_, full) => {
          setChars(full.length);
          const names = [...full.matchAll(/"name"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
          if (names.length) setPreview(names.slice(-4).join(' · '));
        },
      });
      const plan = extractJSON<AIItinerary>(text);
      if (!Array.isArray(plan.days) || !plan.days.length) throw new Error('일정이 비어 있어요');
      setPhase('resolve');
      const flat = plan.days.flatMap((d, di) => (d.places || []).map((p) => ({ ...p, _day: di })));
      setProgress({ done: 0, total: flat.length });
      const resolved = await resolveMany(flat, dest, (done, total) => setProgress({ done, total }), settings.defaultDuration);
      if (ac.signal.aborted) return;
      const failed = flat.filter((_, i) => !resolved[i]).map((p) => p.name);

      const fill = (t: Trip) => {
        const target = trip ? (applyMode === 'replace' ? t.days.map((_, i) => i) : t.days.map((d, i) => (d.places.length ? -1 : i)).filter((i) => i >= 0)) : t.days.map((_, i) => i);
        target.forEach((di) => {
          const src = plan.days[di];
          if (!src) return;
          const day = t.days[di] ?? newDay();
          if (applyMode === 'replace' || !trip) day.places = [];
          day.title = src.title || day.title;
          const srcIndex = plan.days.indexOf(src);
          flat.forEach((p, i) => {
            if (p._day === srcIndex && resolved[i]) day.places.push({ ...resolved[i]!, id: uid() });
          });
          t.days[di] = day;
        });
        if (plan.tips?.length) {
          t.notes = `${t.notes ? t.notes + '\n\n' : ''}💡 AI 여행 팁\n${plan.tips.map((x) => `• ${x}`).join('\n')}`;
        }
        if (plan.packing?.length) {
          const have = new Set(t.checklist.map((c) => c.text));
          plan.packing.filter((x) => !have.has(x)).forEach((text) => t.checklist.push({ id: uid(), text, done: false, group: 'AI 추천' }));
        }
        // AI가 알려 준 장소 사이 이동 방법을 구간 안내로
        absorbMoves(t);
      };

      if (trip) {
        updateTrip(trip.id, fill);
        useUI.getState().requestFit();
        toast(`일정을 채웠어요${failed.length ? ` (못 찾은 장소 ${failed.length}곳)` : ''}`, 'success');
      } else {
        const t = createTrip({
          title: plan.title || `${dest.name} 여행`,
          emoji: '✨',
          destination: {
            name: dest.name,
            lat: dest.lat,
            lng: dest.lng,
            placeId: dest.placeId,
            address: dest.address,
            countryCode: dest.countryCode,
          },
          startDate: start,
          endDate: end,
          travelers: firstTravelers(people),
          localCurrency: currency,
          homeCurrency: settings.homeCurrency,
          defaultMode: settings.defaultMode,
        });
        t.coverUrl = dest.photoUrl;
        fill(t);
        if (plan.summary) t.notes = `📝 ${plan.summary}\n\n${t.notes}`;
        addTrip(t);
        fetchRate(currency, settings.homeCurrency).then((r) => {
          if (r) useApp.getState().updateTrip(t.id, (x) => {
            x.rate = r;
            x.rateUpdatedAt = Date.now();
          }, { undoable: false });
        });
        nav(`/trip/${t.id}`);
        toast(`AI가 일정을 만들었어요${failed.length ? ` (못 찾은 장소 ${failed.length}곳)` : ''}`, 'success');
      }
      if (failed.length) console.info('찾지 못한 장소:', failed);
      onClose();
    } catch (e) {
      if ((e as Error).name === 'AbortError' || ac.signal.aborted) return;
      toast((e as Error).message || 'AI 일정 생성에 실패했어요', 'error');
      setPhase('form');
    }
  };

  const toggle = (s: string) => setStyles((xs) => (xs.includes(s) ? xs.filter((x) => x !== s) : [...xs, s]));

  return (
    <Modal
      open={open}
      onClose={close}
      confirmClose={phase !== 'form' && 'AI가 일정을 짜는 중이에요. 그만둘까요?'}
      title={trip ? 'AI로 일정 채우기' : 'AI로 일정 짜기'}
      footer={
        phase === 'form' ? (
          <>
            <button className="btn-ghost" onClick={close}>
              취소
            </button>
            <button className="btn-primary" onClick={generate}>
              일정 만들기
            </button>
          </>
        ) : (
          <button className="btn-ghost" onClick={close}>
            중단
          </button>
        )
      }
    >
      {phase === 'form' ? (
        <div className="space-y-4">
          {!trip && (
            <>
              <div>
                <label className="label">어디로 가나요?</label>
                <DestinationInput value={dest} onPick={setDest} autoFocus />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">출발일</label>
                  <input
                    type="date"
                    className="input"
                    value={start}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const len = diffDays(start, end);
                      setStart(e.target.value);
                      setEnd(addDays(e.target.value, Math.max(0, len)));
                    }}
                  />
                </div>
                <div>
                  <label className="label">도착일 · {diffDays(start, end) + 1}일</label>
                  <input type="date" className="input" min={start} value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="label">인원</label>
                <div className="flex items-center gap-2">
                  <button className="btn-outline px-3" onClick={() => setPeople(Math.max(1, people - 1))}>
                    −
                  </button>
                  <span className="w-10 text-center font-semibold">{people}명</span>
                  <button className="btn-outline px-3" onClick={() => setPeople(Math.min(20, people + 1))}>
                    +
                  </button>
                </div>
              </div>
            </>
          )}
          {trip && (
            <div>
              <label className="label">적용 방식</label>
              <div className="flex gap-1.5">
                <button className={applyMode === 'empty' ? 'chip chip-on' : 'chip'} onClick={() => setApplyMode('empty')}>
                  빈 날만 채우기
                </button>
                <button className={applyMode === 'replace' ? 'chip chip-on' : 'chip'} onClick={() => setApplyMode('replace')}>
                  전체 새로 짜기
                </button>
              </div>
              {applyMode === 'replace' && <p className="mt-1 text-xs text-amber-600">기존 일정이 모두 바뀌어요 (실행취소 가능)</p>}
            </div>
          )}
          <div>
            <label className="label">여행 스타일 (여러 개 선택)</label>
            <div className="flex flex-wrap gap-1.5">
              {STYLES.map((s) => (
                <button key={s} className={styles.includes(s) ? 'chip chip-on' : 'chip'} onClick={() => toggle(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">일정 강도</label>
              <div className="flex gap-1.5">
                {PACES.map((s) => (
                  <button key={s} className={pace === s ? 'chip chip-on' : 'chip'} onClick={() => setPace(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">예산</label>
              <div className="flex gap-1.5">
                {BUDGETS.map((s) => (
                  <button key={s} className={budget === s ? 'chip chip-on' : 'chip'} onClick={() => setBudget(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div>
            <label className="label">숙소 (선택)</label>
            <input className="input" placeholder="예: 난바역 근처 호텔" value={hotel} onChange={(e) => setHotel(e.target.value)} />
          </div>
          <div>
            <label className="label">추가 요청 (선택)</label>
            <textarea
              className="input min-h-20"
              placeholder="예: 둘째 날 저녁은 오마카세, 오전엔 늦잠, 유니버설 스튜디오 하루 포함"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
            />
          </div>
          {!aiConfigured(settings) && (
            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              AI API 키가 아직 없어요. 설정에서 BAZE 키(또는 Claude, GPT, Gemini 키)를 입력하면 사용할 수 있어요.
            </p>
          )}
          <p className="text-xs text-slate-400">
            사용 모델: {settings.aiProvider} · {settings.aiModels[settings.aiProvider] || '미설정'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center py-8 text-center">
          <div className="mb-4 grid h-14 w-14 place-items-center rounded-full border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300">
            <PenLine size={22} strokeWidth={1.6} className="animate-pulse" />
          </div>
          {phase === 'gen' ? (
            <>
              <p className="display text-lg">일정을 짜고 있어요…</p>
              <p className="mt-1 text-sm text-slate-500">{chars > 0 ? `${chars.toLocaleString()}자 작성 중` : '생각 중'}</p>
              {preview && <p className="mt-3 line-clamp-2 max-w-sm text-sm text-violet-700 dark:text-violet-300">{preview}</p>}
            </>
          ) : (
            <>
              <p className="display text-lg">지도에서 장소를 확인하는 중…</p>
              <p className="mt-1 flex items-center gap-2 text-sm text-slate-500">
                <Spinner size={14} /> {progress.done} / {progress.total}
              </p>
              <div className="mt-3 h-1.5 w-56 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full bg-slate-900 transition-all dark:bg-slate-100" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
