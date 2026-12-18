import { useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Trash2, ArrowRight, Pencil, Calculator } from 'lucide-react';
import { By } from './SharedUI';
import type { Expense, ExpenseCategory, Trip } from '../types';
import { toast, useApp } from '../store';
import { fetchRate } from '../lib/external';
import { EXPENSE_META, fmtDate, fmtMoney, today, uid, clsx } from '../lib/utils';
import { computeDay } from '../lib/schedule';
import { applyRateToAll, expenseHome, rateOf, setTripRate, stampRate } from '../lib/money';
import { Modal, NumberInput, Empty, Spinner } from './ui';


export default function BudgetTab({ trip }: { trip: Trip }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [rateLoading, setRateLoading] = useState(false);
  const [calc, setCalc] = useState<number | undefined>(1000);

  const refreshRate = async (silent = false) => {
    setRateLoading(true);
    const r = await fetchRate(trip.localCurrency, trip.homeCurrency);
    setRateLoading(false);
    if (r) {
      updateTrip(trip.id, (t) => {
        setTripRate(t, r);
        t.rateUpdatedAt = Date.now();
        t.manualRate = false;
      }, { undoable: false });
      if (!silent) toast('환율을 업데이트했어요', 'success');
    } else if (!silent) toast('환율을 가져오지 못했어요. 직접 입력해 주세요.', 'error');
  };

  useEffect(() => {
    if (trip.localCurrency === trip.homeCurrency) return;
    const stale = !trip.rateUpdatedAt || Date.now() - trip.rateUpdatedAt > 12 * 3600 * 1000;
    if (!trip.manualRate && (!trip.rate || stale)) void refreshRate(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, trip.localCurrency]);

  const stats = useMemo(() => {
    const byCat = {} as Record<ExpenseCategory, number>;
    let total = 0;
    for (const e of trip.expenses) {
      const v = expenseHome(trip, e);
      total += v;
      byCat[e.category] = (byCat[e.category] ?? 0) + v;
    }
    const planned = trip.days.reduce((s, d, i) => s + computeDay(trip, d, i).cost, 0) * trip.travelers.length;
    // 정산
    const bal: Record<string, number> = Object.fromEntries(trip.travelers.map((n) => [n, 0]));
    for (const e of trip.expenses) {
      const v = expenseHome(trip, e);
      const split = e.split.filter((n) => n in bal);
      if (!e.paidBy || !(e.paidBy in bal) || !split.length) continue;
      bal[e.paidBy] += v;
      split.forEach((n) => (bal[n] -= v / split.length));
    }
    const debtors = Object.entries(bal).filter(([, v]) => v < -1).map(([n, v]) => ({ n, v: -v })).sort((a, b) => b.v - a.v);
    const creditors = Object.entries(bal).filter(([, v]) => v > 1).map(([n, v]) => ({ n, v })).sort((a, b) => b.v - a.v);
    const transfers: { from: string; to: string; amount: number }[] = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(debtors[i].v, creditors[j].v);
      transfers.push({ from: debtors[i].n, to: creditors[j].n, amount: amt });
      debtors[i].v -= amt;
      creditors[j].v -= amt;
      if (debtors[i].v < 1) i++;
      if (creditors[j].v < 1) j++;
    }
    return { total, byCat, planned, transfers, bal };
  }, [trip]);

  const byDate = useMemo(() => {
    const g: Record<string, Expense[]> = {};
    [...trip.expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).forEach((e) => (g[e.date] ??= []).push(e));
    return Object.entries(g);
  }, [trip.expenses]);

  // 지금 환율과 다른 환율로 고정된 현지 통화 지출 수
  const staleRates = trip.expenses.filter((e) => e.currency === trip.localCurrency && e.rate != null && e.rate !== trip.rate).length;
  const pct = trip.budget ? Math.min(100, (stats.total / trip.budget) * 100) : 0;
  const multiCurrency = trip.localCurrency !== trip.homeCurrency;
  const H = (n: number) => fmtMoney(n, trip.homeCurrency);

  return (
    <div className="space-y-3">
      <section className="card p-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="eyebrow">총 지출</p>
            <p className="display mt-1 text-[28px] leading-tight">{H(stats.total)}</p>
            <p className="text-xs text-slate-500">1인당 {H(stats.total / Math.max(1, trip.travelers.length))}</p>
          </div>
          <div className="text-right">
            {trip.budget ? (
              <>
                <p className="text-xs font-semibold text-slate-500">예산 {H(trip.budget)}</p>
                <p className={clsx('text-sm font-bold', stats.total > trip.budget ? 'text-rose-600' : 'text-emerald-600')}>
                  {stats.total > trip.budget ? `${H(stats.total - trip.budget)} 초과` : `${H(trip.budget - stats.total)} 남음`}
                </p>
              </>
            ) : (
              <button
                className="btn-soft py-1.5 text-xs"
                onClick={() => {
                  const v = prompt(`총 예산 (${trip.homeCurrency})`);
                  const n = Number(v?.replace(/,/g, ''));
                  if (v && Number.isFinite(n)) updateTrip(trip.id, (t) => void (t.budget = n));
                }}
              >
                예산 설정
              </button>
            )}
          </div>
        </div>
        {trip.budget ? (
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className={clsx('h-full rounded-full transition-all', pct >= 100 ? 'bg-rose-500' : pct > 80 ? 'bg-amber-500' : 'bg-slate-900 dark:bg-slate-100')} style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        {stats.planned > 0 && (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            일정에 적어둔 장소 비용 합계 (전원): <b>{fmtMoney(stats.planned, trip.localCurrency)}</b>
            {multiCurrency && trip.rate ? ` ≈ ${H(stats.planned * trip.rate)}` : ''}
          </p>
        )}
        {Object.keys(stats.byCat).length > 0 && (
          <div className="mt-4 space-y-1.5">
            {(Object.entries(stats.byCat) as [ExpenseCategory, number][])
              .sort((a, b) => b[1] - a[1])
              .map(([c, v]) => (
                <div key={c} className="flex items-center gap-2 text-xs">
                  <span className="flex w-20 shrink-0 items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: EXPENSE_META[c].color }} />
                    {EXPENSE_META[c].label}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full" style={{ width: `${(v / stats.total) * 100}%`, background: EXPENSE_META[c].color }} />
                  </div>
                  <span className="w-24 shrink-0 text-right font-medium">{H(v)}</span>
                </div>
              ))}
          </div>
        )}
      </section>

      {multiCurrency && (
        <section className="card p-4">
          <div className="flex items-center gap-2">
            <p className="display flex-1 text-[17px]">환율</p>
            <button className="icon-btn h-8 w-8" onClick={() => refreshRate()} title="최신 환율 불러오기">
              {rateLoading ? <Spinner /> : <RefreshCw size={15} />}
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2 text-sm">
            <span>1 {trip.localCurrency} =</span>
            <NumberInput
              className="w-28 py-1.5"
              value={trip.rate}
              onChange={(v) =>
                updateTrip(trip.id, (t) => {
                  setTripRate(t, v);
                  t.manualRate = true;
                }, { undoable: false })
              }
            />
            <span>{trip.homeCurrency}</span>
            {trip.manualRate && <span className="badge bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">직접 입력</span>}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            지출은 적은 때의 환율로 고정돼요. 환율이 바뀌어도 이미 적은 지출과 정산 금액은 그대로예요.
            {staleRates > 0 && trip.rate ? (
              <button
                className="ml-1 font-semibold text-slate-900 underline underline-offset-2 dark:text-slate-100"
                onClick={() => {
                  if (!confirm(`${trip.localCurrency} 지출 ${staleRates}건을 지금 환율(${trip.rate})로 다시 계산할까요? 정산 금액이 바뀌어요.`)) return;
                  updateTrip(trip.id, (t) => applyRateToAll(t));
                  toast('모든 지출에 지금 환율을 적용했어요', 'success', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
                }}
              >
                지금 환율로 모두 다시 계산
              </button>
            ) : null}
          </p>
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-sm dark:bg-slate-800/60">
            <Calculator size={15} className="text-slate-400" />
            <NumberInput className="w-28 py-1" value={calc} onChange={setCalc} />
            <span>{trip.localCurrency}</span>
            <ArrowRight size={14} className="text-slate-400" />
            <b>{H((calc ?? 0) * (trip.rate ?? 0))}</b>
          </div>
        </section>
      )}

      {trip.travelers.length > 1 && trip.expenses.length > 0 && (
        <section className="card p-4">
          <p className="display mb-2 text-[17px]">정산</p>
          <div className="mb-2 flex flex-wrap gap-1.5 text-xs">
            {Object.entries(stats.bal).map(([n, v]) => (
              <span key={n} className={clsx('badge', v >= 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300')}>
                {n} {v >= 0 ? '+' : ''}
                {H(v)}
              </span>
            ))}
          </div>
          {stats.transfers.length === 0 ? (
            <p className="text-sm text-slate-500">정산할 금액이 없어요.</p>
          ) : (
            <ul className="space-y-1">
              {stats.transfers.map((t, i) => (
                <li key={i} className="flex items-center gap-2 text-sm">
                  <b>{t.from}</b> <ArrowRight size={14} className="text-slate-400" /> <b>{t.to}</b>
                  <span className="ml-auto font-semibold">{H(t.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center px-4 py-3">
          <p className="display flex-1 text-[17px]">지출 내역 <span className="font-sans text-sm font-medium tracking-normal text-slate-400">{trip.expenses.length}</span></p>
          <button
            className="btn-primary py-1.5"
            onClick={() =>
              setEditing({
                id: '',
                title: '',
                amount: 0,
                currency: trip.localCurrency,
                category: 'food',
                paidBy: trip.travelers[0],
                split: [...trip.travelers],
                date: today() >= trip.startDate && today() <= trip.endDate ? today() : trip.startDate,
                createdAt: Date.now(),
              })
            }
          >
            <Plus size={15} /> 지출 추가
          </button>
        </div>
        {byDate.length === 0 ? (
          <Empty title="아직 기록한 지출이 없어요" desc="항공권·숙소부터 현지에서 쓴 돈까지 기록해 보세요." />
        ) : (
          byDate.map(([date, list]) => (
            <div key={date}>
              <p className="bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-500 dark:bg-slate-800/50">
                {fmtDate(date)} · {H(list.reduce((s, e) => s + expenseHome(trip, e), 0))}
              </p>
              {list.map((e) => (
                <button key={e.id} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => setEditing(e)}>
                  <span className="w-1 self-stretch shrink-0 rounded-full" style={{ background: EXPENSE_META[e.category].color }} title={EXPENSE_META[e.category].label} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{e.title || EXPENSE_META[e.category].label}</span>
                    <span className="block text-xs text-slate-500">
                      {e.paidBy ? `${e.paidBy} 결제` : ''}
                      {trip.travelers.length > 1 && e.split.length ? ` · ${e.split.length === trip.travelers.length ? '전원' : e.split.join(', ')} 분담` : ''}
                      <By name={e.by} className="ml-1.5" />
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-bold">{fmtMoney(e.amount, e.currency)}</span>
                    {e.currency !== trip.homeCurrency && rateOf(trip, e) ? <span className="block text-[11px] text-slate-400">≈ {H(expenseHome(trip, e))}</span> : null}
                  </span>
                </button>
              ))}
            </div>
          ))
        )}
      </section>

      <ExpenseDialog trip={trip} expense={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function ExpenseDialog({ trip, expense, onClose }: { trip: Trip; expense: Expense | null; onClose: () => void }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const [e, setE] = useState<Expense | null>(expense);
  useEffect(() => setE(expense), [expense]);
  if (!e) return null;
  const isNew = !e.id;
  // 고칠 때는 처음 적은 때의 환율을 지킨다 (통화를 바꾸면 지금 환율)
  const dialogRate = expense && expense.currency === e.currency ? rateOf(trip, e) : rateOf(trip, { currency: e.currency });
  const save = () => {
    if (!e.amount) return toast('금액을 입력해 주세요', 'error');
    updateTrip(trip.id, (t) => {
      if (isNew) t.expenses.push(stampRate(t, { ...e, id: uid(), createdAt: Date.now() }));
      else {
        const i = t.expenses.findIndex((x) => x.id === e.id);
        if (i >= 0) t.expenses[i] = stampRate(t, e, t.expenses[i]);
      }
    });
    onClose();
  };
  return (
    <Modal
      open={!!expense}
      onClose={onClose}
      title={isNew ? '지출 추가' : (
        <span className="flex items-center gap-1.5">
          <Pencil size={16} /> 지출 수정
        </span>
      )}
      footer={
        <>
          {!isNew && (
            <button
              className="btn-danger mr-auto"
              onClick={() => {
                updateTrip(trip.id, (t) => void (t.expenses = t.expenses.filter((x) => x.id !== e.id)));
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
        <div className="flex gap-2">
          <NumberInput className="flex-1 text-lg font-bold" value={e.amount || undefined} onChange={(v) => setE({ ...e, amount: v ?? 0 })} placeholder="금액" />
          {trip.localCurrency !== trip.homeCurrency && (
            <div className="flex overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
              {[trip.localCurrency, trip.homeCurrency].map((c) => (
                <button key={c} className={clsx('px-3 text-sm font-semibold', e.currency === c ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500')} onClick={() => setE({ ...e, currency: c })}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </div>
        {e.currency !== trip.homeCurrency && dialogRate ? (
          <p className="-mt-1 text-xs text-slate-500">
            ≈ {fmtMoney(e.amount * dialogRate, trip.homeCurrency)} · 환율 {dialogRate} {isNew ? '' : '(적은 때 기준)'}
          </p>
        ) : null}
        <input className="input" placeholder="내용 (예: 이치란 라멘)" value={e.title} onChange={(x) => setE({ ...e, title: x.target.value })} />
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(EXPENSE_META) as ExpenseCategory[]).map((c) => (
            <button key={c} className={e.category === c ? 'chip chip-on' : 'chip'} onClick={() => setE({ ...e, category: c })}>
              <span className="h-2 w-2 rounded-full" style={{ background: EXPENSE_META[c].color }} /> {EXPENSE_META[c].label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">날짜</label>
            <input type="date" className="input" value={e.date} onChange={(x) => x.target.value && setE({ ...e, date: x.target.value })} />
          </div>
          {trip.travelers.length > 1 && (
            <div>
              <label className="label">결제한 사람</label>
              <select className="input" value={e.paidBy} onChange={(x) => setE({ ...e, paidBy: x.target.value })}>
                {trip.travelers.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </div>
          )}
        </div>
        {trip.travelers.length > 1 && (
          <div>
            <label className="label">나눠 낼 사람</label>
            <div className="flex flex-wrap gap-1.5">
              {trip.travelers.map((n) => (
                <button
                  key={n}
                  className={e.split.includes(n) ? 'chip chip-on' : 'chip'}
                  onClick={() => setE({ ...e, split: e.split.includes(n) ? e.split.filter((x) => x !== n) : [...e.split, n] })}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
