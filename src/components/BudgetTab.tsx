import { useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, ArrowRight, Calculator } from 'lucide-react';
import { By } from './SharedUI';
import type { Expense, ExpenseCategory, Trip } from '../types';
import { openExpense, toast, useApp } from '../store';
import { fetchRate } from '../lib/external';
import { EXPENSE_META, fmtDate, fmtMoney, clsx } from '../lib/utils';
import { computeDay } from '../lib/schedule';
import { newExpense } from '../lib/expense';
import { applyRateToAll, expenseHome, rateOf, setTripRate } from '../lib/money';
import { NumberInput, Empty, Spinner } from './ui';
import PassSection from './PassSection';
import ReceiptButton from './ReceiptButton';
import SettleSection from './SettleSection';
import WhoAmI from './WhoAmI';

export default function BudgetTab({ trip }: { trip: Trip }) {
  const updateTrip = useApp((s) => s.updateTrip);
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
    return { total, byCat, planned };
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
  const isEveryone = (e: Expense) => e.split.length === trip.travelers.length && trip.travelers.every((n) => e.split.includes(n));

  return (
    <div className="space-y-3">
      <WhoAmI trip={trip} />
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
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn-primary" onClick={() => openExpense(newExpense(trip))}>
            <Plus size={16} /> 지출 추가
          </button>
          <ReceiptButton trip={trip} className="btn-outline" />
        </div>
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

      <SettleSection trip={trip} />

      <PassSection trip={trip} />

      <section className="card overflow-hidden">
        <p className="display px-4 py-3 text-[17px]">
          지출 내역 <span className="font-sans text-sm font-medium tracking-normal text-slate-400">{trip.expenses.length}</span>
        </p>
        {byDate.length === 0 ? (
          <Empty title="아직 기록한 지출이 없어요" desc="항공권·숙소부터 현지에서 쓴 돈까지 기록해 보세요." />
        ) : (
          byDate.map(([date, list]) => (
            <div key={date}>
              <p className="bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-500 dark:bg-slate-800/50">
                {fmtDate(date)} · {H(list.reduce((s, e) => s + expenseHome(trip, e), 0))}
              </p>
              {list.map((e) => (
                <button key={e.id} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => openExpense(e)}>
                  <span className="w-1 self-stretch shrink-0 rounded-full" style={{ background: EXPENSE_META[e.category].color }} title={EXPENSE_META[e.category].label} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{e.title || EXPENSE_META[e.category].label}</span>
                    <span className="block text-xs text-slate-500">
                      {e.paidBy ? `${e.paidBy} 결제` : <b className="font-semibold text-amber-700 dark:text-amber-300">결제한 사람 없음</b>}
                      {trip.travelers.length > 1 && e.split.length ? ` · ${isEveryone(e) ? '전원' : e.split.join(', ')} 분담` : ''}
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
    </div>
  );
}
