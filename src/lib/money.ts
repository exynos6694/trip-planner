/**
 * 지출 환산과 환율.
 * 지출은 적은 때의 환율(expense.rate)로 고정한다. 그래야 환율이 바뀌어도 이미 낸 돈의 정산 금액이 달라지지 않는다.
 * 환율을 모르는 채로 적은 지출만 여행의 지금 환율(trip.rate)을 따라간다.
 */
import type { Expense, Trip } from '../types';

/** 이 지출에 적용되는 환율 (1 지출 통화 = ? 홈 통화). 홈 통화 지출이면 1, 알 수 없으면 undefined */
export const rateOf = (t: Trip, e: Pick<Expense, 'currency' | 'rate'>): number | undefined => {
  if (e.currency === t.homeCurrency) return 1;
  if (e.rate != null && Number.isFinite(e.rate)) return e.rate;
  return e.currency === t.localCurrency ? t.rate : undefined;
};

/** 지출을 홈 통화로. 환율을 모르면 현지 통화는 0, 그 밖의 통화는 금액 그대로 */
export const expenseHome = (t: Trip, e: Pick<Expense, 'amount' | 'currency' | 'rate'>): number => {
  const r = rateOf(t, e);
  if (r != null) return e.amount * r;
  return e.currency === t.localCurrency ? 0 : e.amount;
};

/** 아직 환율이 고정되지 않은 현지 통화 지출을 지금 환율로 고정한다 (immer 초안에 쓴다) */
export const freezeRates = (t: Trip) => {
  if (!t.rate || t.localCurrency === t.homeCurrency) return;
  for (const e of t.expenses) if (e.currency === t.localCurrency && e.rate == null) e.rate = t.rate;
};

/** 여행 환율을 바꾼다. 바꾸기 전에 기존 지출을 예전 환율로 고정해 둔다 (immer 초안에 쓴다) */
export const setTripRate = (t: Trip, rate: number | undefined) => {
  if (rate !== t.rate) freezeRates(t);
  t.rate = rate;
};

/** 모든 현지 통화 지출을 지금 환율로 다시 맞춘다 (실제 환전한 환율을 직접 넣었을 때) */
export const applyRateToAll = (t: Trip) => {
  if (!t.rate) return;
  for (const e of t.expenses) if (e.currency === t.localCurrency) e.rate = t.rate;
};

/** 저장할 지출에 환율을 붙인다: 홈 통화면 없애고, 통화를 바꿨으면 새로 잡고, 그대로면 처음 환율을 지킨다 */
export const stampRate = (t: Trip, e: Expense, prev?: Expense): Expense => {
  const { rate: _old, ...rest } = e;
  void _old;
  if (e.currency === t.homeCurrency) return rest;
  const keep = prev && prev.currency === e.currency ? prev.rate : undefined;
  const rate = keep ?? (e.currency === t.localCurrency ? t.rate : undefined);
  return rate != null ? { ...rest, rate } : rest;
};
