import { useMemo, useState } from 'react';
import { CheckCircle2, Plus, Trash2, TrainFront, Wallet, X } from 'lucide-react';
import { By } from './SharedUI';
import type { Trip, TransitPass } from '../types';
import { openExpense, toast, useApp } from '../store';
import { expenseForPass, recordedAs } from '../lib/expense';
import { getMe } from '../lib/me';
import { passList, passRange, passResult, type PassResult } from '../lib/pass';
import { isChanged, patchChanged } from '../lib/patch';
import { addDays, fmtDate, fmtMoney, uid, clsx } from '../lib/utils';
import { Modal, NumberInput } from './ui';

type Fares = Record<string, number | undefined>;

const rangeLabel = (trip: Trip, p: TransitPass) => {
  const [a, b] = passRange(trip, p);
  const d = (i: number) => fmtDate(addDays(trip.startDate, i), false);
  return a === b ? `${a + 1}일차 (${d(a)})` : `${a + 1}~${b + 1}일차 (${d(a)}~${d(b)})`;
};

/** 손익 한 줄 요약 */
const verdict = (trip: Trip, r: PassResult) => {
  const L = (n: number) => fmtMoney(n, trip.localCurrency);
  if (r.gain == null) return { tone: 'none' as const, text: '환율을 몰라 비교할 수 없어요' };
  if (r.rides === 0) return { tone: 'none' as const, text: r.unknown ? '구간 요금을 적어 주세요' : '탈 구간이 없어요' };
  if (r.gain > 0) return { tone: 'good' as const, text: `${L(r.gain)} 이득` };
  if (r.gain < 0) return { tone: 'bad' as const, text: `${L(-r.gain)} 손해` };
  return { tone: 'none' as const, text: '딱 본전' };
};

const TONE = {
  good: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  bad: 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  none: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

/** 경비 탭의 교통패스 손익 카드 */
export default function PassSection({ trip }: { trip: Trip }) {
  const [editing, setEditing] = useState<TransitPass | null>(null);
  const passes = passList(trip);
  const results = useMemo(() => passes.map((p) => passResult(trip, p)), [trip, passes]);

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center px-4 py-3">
        <p className="display flex-1 text-[17px]">교통패스 손익</p>
        <button
          className="btn-soft py-1.5 text-xs"
          onClick={() => setEditing({ id: '', name: '', price: 0, currency: trip.localCurrency, startDay: 0, days: 1, rides: [] })}
        >
          <Plus size={14} /> 패스 추가
        </button>
      </div>
      {passes.length === 0 ? (
        <p className="px-4 pb-4 text-xs leading-relaxed text-slate-500">
          살까 말까 고민되는 패스를 넣어 보세요. 그 기간 일정의 대중교통 요금을 모아 패스 값과 견줘 드려요.
        </p>
      ) : (
        <ul>
          {passes.map((p, i) => {
            const r = results[i];
            const v = verdict(trip, r);
            return (
              <li key={p.id} className="border-t border-slate-100 dark:border-slate-800">
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => setEditing(p)}>
                  <TrainFront size={18} strokeWidth={1.6} className="shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="truncate">{p.name || '이름 없는 패스'}</span>
                      {recordedAs(trip, p.id) && <span className="badge shrink-0 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">샀어요</span>}
                      <By name={p.by} />
                    </span>
                    <span className="block text-xs text-slate-500">
                      {rangeLabel(trip, p)} · 패스 {fmtMoney(p.price, p.currency)} · 따로 내면 {fmtMoney(r.fares, trip.localCurrency)}
                      {r.unknown ? ` · 요금 모름 ${r.unknown}구간` : ''}
                    </span>
                  </span>
                  <span className={clsx('badge shrink-0', TONE[v.tone])}>{v.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <PassDialog key={editing.id} trip={trip} pass={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function PassDialog({ trip, pass, onClose }: { trip: Trip; pass: TransitPass; onClose: () => void }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const [p, setP] = useState(pass);
  // 창을 열 때의 요금표. 저장할 때 내가 고친 칸만 옮긴다
  const [fares0] = useState<Fares>(() => ({ ...trip.fares }));
  const [fares, setFares] = useState<Fares>(fares0);

  const isNew = !p.id;
  const recorded = isNew ? undefined : recordedAs(trip, p.id);
  const n = Math.max(1, trip.travelers.length);
  const multi = trip.localCurrency !== trip.homeCurrency;
  const L = (v: number) => fmtMoney(v, trip.localCurrency);
  const home = (v: number) => (multi && trip.rate ? ` ≈ ${fmtMoney(v * trip.rate, trip.homeCurrency)}` : '');
  const r = passResult(trip, p, fares);
  const v = verdict(trip, r);
  const [a] = passRange(trip, p);
  const maxDays = trip.days.length - a;

  const save = () => {
    if (!p.price) return toast('패스 가격을 입력해 주세요', 'error');
    const id = p.id || uid();
    const saved: TransitPass = { ...p, id, name: p.name.trim(), startDay: a, days: Math.min(maxDays, Math.max(1, p.days)), rides: p.rides.filter((x) => x.fare > 0) };
    if (isNew && getMe().name) saved.by = getMe().name;
    updateTrip(trip.id, (t) => {
      const list = [...passList(t)];
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) patchChanged(list[i], pass, saved);
      else list.push(saved);
      t.passes = list;
      const now = { ...t.fares };
      for (const k of new Set([...Object.keys(fares0), ...Object.keys(fares)])) {
        const val = fares[k];
        if (val === fares0[k]) continue;
        if (val != null && Number.isFinite(val) && val >= 0) now[k] = val;
        else delete now[k];
      }
      if (Object.keys(now).length || t.fares) t.fares = now;
    });
    onClose();
    if (isNew) toast('패스를 추가했어요', 'success', { label: '지출로 적기', run: () => openExpense(expenseForPass(trip, saved)) });
  };

  let lastDay = -1;
  return (
    <Modal
      open
      onClose={onClose}
      confirmClose={(isChanged(pass, p) || isChanged(fares0, fares)) && '고친 내용을 저장하지 않고 닫을까요?'}
      title={isNew ? '교통패스 추가' : '교통패스 손익'}
      footer={
        <>
          {!isNew && (
            <button
              className="btn-danger mr-auto"
              onClick={() => {
                updateTrip(trip.id, (t) => void (t.passes = passList(t).filter((x) => x.id !== p.id)));
                onClose();
              }}
            >
              <Trash2 size={15} /> 삭제
            </button>
          )}
          <button className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn-primary" onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <input className="input" placeholder="패스 이름 (예: 오사카 메트로 1일권)" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        <div>
          <label className="label">1인 가격</label>
          <div className="flex gap-2">
            <NumberInput className="flex-1 text-lg font-bold" value={p.price || undefined} onChange={(x) => setP({ ...p, price: x ?? 0 })} placeholder="가격" />
            {multi && (
              <div className="flex overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                {[trip.localCurrency, trip.homeCurrency].map((c) => (
                  <button key={c} className={clsx('px-3 text-sm font-semibold', p.currency === c ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500')} onClick={() => setP({ ...p, currency: c })}>
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">쓰기 시작하는 날</label>
            <select className="input" value={a} onChange={(e) => setP({ ...p, startDay: Number(e.target.value) })}>
              {trip.days.map((_, i) => (
                <option key={i} value={i}>
                  {i + 1}일차 · {fmtDate(addDays(trip.startDate, i))}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">유효 일수</label>
            <select className="input" value={Math.min(maxDays, Math.max(1, p.days))} onChange={(e) => setP({ ...p, days: Number(e.target.value) })}>
              {Array.from({ length: maxDays }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}일
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label">이 기간의 대중교통 구간 (1인 요금, {trip.localCurrency})</label>
          {r.legs.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-500 dark:bg-slate-800/60">
              이 기간 일정에 대중교통으로 이동하는 구간이 없어요. 일정에서 이동수단을 대중교통으로 바꾸거나, 아래에 탈 것을 직접 적어 주세요.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {r.legs.map((l) => {
                const head = l.dayIndex !== lastDay;
                lastDay = l.dayIndex;
                const ai = l.source === 'ai' ? l.fare : undefined;
                return (
                  <li key={l.key}>
                    {head && <p className="bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-500 dark:bg-slate-800/50">{l.dayIndex + 1}일차 · {fmtDate(addDays(trip.startDate, l.dayIndex))}</p>}
                    <div className="flex items-center gap-2 px-3 py-2">
                      <input
                        type="checkbox"
                        className="shrink-0"
                        checked={!l.skipped}
                        title="이 패스로 탈 수 있는 구간"
                        aria-label={`${l.from}에서 ${l.to}까지 패스로 타기`}
                        onChange={(e) => {
                          const skip = { ...(p.skip ?? {}) };
                          if (e.target.checked) delete skip[l.key];
                          else skip[l.key] = true;
                          setP({ ...p, skip });
                        }}
                      />
                      <span className={clsx('min-w-0 flex-1', l.skipped && 'opacity-40')}>
                        <span className="block truncate text-sm">
                          {l.from} → {l.to}
                        </span>
                        {l.note && <span className="block truncate text-[11px] text-slate-400">{l.note}</span>}
                      </span>
                      <NumberInput
                        className="w-20 shrink-0 py-1 text-right text-sm"
                        value={fares[l.key]}
                        placeholder={ai != null ? String(ai) : '요금'}
                        onChange={(x) => setFares({ ...fares, [l.key]: x })}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {r.legs.length > 0 && <p className="mt-1 text-[11px] text-slate-400">체크를 끄면 이 패스로 못 타는 구간이에요. 흐린 숫자는 AI 이동 안내에서 읽은 요금이라 실제와 다를 수 있어요.</p>}
        </div>

        <div>
          <label className="label">일정에 없는 탑승 (공항 왕복, 숙소 오가는 길 등)</label>
          <div className="space-y-1.5">
            {p.rides.map((x, i) => {
              const patch = (v: Partial<typeof x>) => setP({ ...p, rides: p.rides.map((y, j) => (j === i ? { ...y, ...v } : y)) });
              return (
                <div key={x.id} className="flex items-center gap-1.5">
                  <input className="input min-w-0 flex-1 py-1.5 text-sm" placeholder="어디서 어디로" value={x.title} onChange={(e) => patch({ title: e.target.value })} />
                  <NumberInput className="w-20 shrink-0 py-1.5 text-right text-sm" value={x.fare || undefined} placeholder="요금" onChange={(f) => patch({ fare: f ?? 0 })} />
                  <span className="text-xs text-slate-400">×</span>
                  <NumberInput className="w-12 shrink-0 py-1.5 text-center text-sm" value={x.count ?? 1} onChange={(c) => patch({ count: c && c > 0 ? Math.floor(c) : undefined })} />
                  <button className="icon-btn h-8 w-8 shrink-0" aria-label="지우기" onClick={() => setP({ ...p, rides: p.rides.filter((_, j) => j !== i) })}>
                    <X size={15} />
                  </button>
                </div>
              );
            })}
            <button className="btn-soft py-1.5 text-xs" onClick={() => setP({ ...p, rides: [...p.rides, { id: uid(), title: '', fare: 0 }] })}>
              <Plus size={14} /> 탑승 추가
            </button>
          </div>
        </div>

        <div className={clsx('rounded-xl px-3.5 py-3', TONE[v.tone])}>
          <div className="flex items-baseline justify-between text-xs">
            <span>따로 내면 ({r.rides}번)</span>
            <b>{L(r.fares)}</b>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between text-xs">
            <span>패스 가격</span>
            <b>{r.price != null ? L(r.price) : fmtMoney(p.price, p.currency)}</b>
          </div>
          <p className="mt-2 text-[15px] font-bold">
            {r.gain == null || r.rides === 0 ? v.text : r.gain === 0 ? '딱 본전이에요' : `패스가 1인 ${L(Math.abs(r.gain))}${home(Math.abs(r.gain))} ${r.gain > 0 ? '이득이에요' : '손해예요'}`}
          </p>
          <p className="mt-0.5 text-xs">
            {r.gain != null && r.rides > 0 && r.gain !== 0 && n > 1 ? `${n}명이면 ${L(Math.abs(r.gain) * n)} ${r.gain > 0 ? '아껴요' : '더 들어요'}. ` : ''}
            {r.ridesToEven ? `지금 평균 요금으로 ${r.ridesToEven}번 더 타면 본전이에요. ` : ''}
            {r.unknown ? `요금을 모르는 ${r.unknown}구간은 빠져 있어요.` : ''}
          </p>
        </div>

        {recorded ? (
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <CheckCircle2 size={14} className="shrink-0 text-emerald-600" /> 지출에 {fmtMoney(recorded.amount, recorded.currency)} 적어 뒀어요{recorded.paidBy ? ` (${recorded.paidBy} 결제)` : ''}
          </p>
        ) : (
          !isNew &&
          p.price > 0 && (
            <button
              className="btn-outline w-full"
              onClick={() => {
                save();
                openExpense(expenseForPass(trip, p));
              }}
            >
              <Wallet size={15} /> 샀어요, 지출로 적기 ({n > 1 ? `${n}명 ` : ''}
              {fmtMoney(p.price * n, p.currency)})
            </button>
          )
        )}
      </div>
    </Modal>
  );
}
