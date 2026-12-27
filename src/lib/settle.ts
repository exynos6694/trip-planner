/**
 * 정산: 누가 누구에게 얼마를 보내야 하는지, 그리고 이미 보낸 돈(송금 완료).
 * 송금 완료는 금액과 함께 따로 적어 두고(trip.settlements) 잔액에서 뺀다.
 * 그래서 송금 뒤에 지출이 더 생기면 차액만 다시 '보낼 돈'으로 나온다.
 */
import type { Expense, Settlement, Trip } from '../types';
import { expenseHome } from './money';
import { strangersOf } from './people';
import { fmtMoney, fmtRange } from './utils';

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export interface PersonSum {
  name: string;
  /** 결제한 돈 (홈 통화) */
  paid: number;
  /** 내 몫 (홈 통화) */
  share: number;
}

/** 이보다 작은 차이는 정산이 끝난 것으로 본다 (나눗셈 끝수) */
const EPS = 1;

/** 저장된 송금 기록 (모양이 깨진 것은 버린다) */
export const settlementsOf = (t: Trip): Settlement[] =>
  Array.isArray(t.settlements) ? t.settlements.filter((s) => s && typeof s.id === 'string' && typeof s.from === 'string' && typeof s.to === 'string' && Number.isFinite(s.amount)) : [];

export const settle = (t: Trip) => {
  // 일행에서 빠진 이름이 지출에 남아 있어도 그 돈이 조용히 사라지지 않게 함께 계산한다
  const strangers = strangersOf(t);
  const names = [...t.travelers, ...strangers.map((x) => x.name)];
  const people: Record<string, PersonSum> = Object.fromEntries(names.map((n) => [n, { name: n, paid: 0, share: 0 }]));
  const bal: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
  /** 결제한 사람이나 나눠 낼 사람이 비어 있어 계산하지 못한 지출 */
  const skipped: Expense[] = [];
  for (const e of t.expenses) {
    const v = expenseHome(t, e);
    const { split } = e;
    if (!e.paidBy || !split.length) {
      skipped.push(e);
      continue;
    }
    bal[e.paidBy] += v;
    people[e.paidBy].paid += v;
    for (const n of split) {
      bal[n] -= v / split.length;
      people[n].share += v / split.length;
    }
  }
  const done = settlementsOf(t);
  for (const s of done) {
    if (!(s.from in bal) || !(s.to in bal)) continue;
    bal[s.from] += s.amount;
    bal[s.to] -= s.amount;
  }
  const debtors = Object.entries(bal).filter(([, v]) => v < -EPS).map(([n, v]) => ({ n, v: -v })).sort((a, b) => b.v - a.v);
  const creditors = Object.entries(bal).filter(([, v]) => v > EPS).map(([n, v]) => ({ n, v })).sort((a, b) => b.v - a.v);
  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].v, creditors[j].v);
    transfers.push({ from: debtors[i].n, to: creditors[j].n, amount });
    debtors[i].v -= amount;
    creditors[j].v -= amount;
    if (debtors[i].v < EPS) i++;
    if (creditors[j].v < EPS) j++;
  }
  for (const n in bal) if (Math.abs(bal[n]) < EPS) bal[n] = 0;
  return { bal, people: Object.values(people), transfers, done, strangers, skipped };
};

/** 보낼 돈 하나를 송금 완료로 적는다 (immer 초안에 쓴다) */
export const markPaid = (t: Trip, tr: Transfer, s: { id: string; by?: string; at?: number }) => {
  const item: Settlement = { id: s.id, from: tr.from, to: tr.to, amount: Math.round(tr.amount * 100) / 100, at: s.at ?? Date.now() };
  if (s.by) item.by = s.by;
  t.settlements = [...settlementsOf(t), item];
};

/** 송금 완료를 취소한다 (immer 초안에 쓴다) */
export const unmarkPaid = (t: Trip, id: string) => {
  t.settlements = settlementsOf(t).filter((s) => s.id !== id);
};

/** 카카오톡 등에 붙여 넣을 정산 문구 */
export const settleText = (t: Trip): string => {
  const H = (n: number) => fmtMoney(n, t.homeCurrency);
  const { people, transfers, done, skipped } = settle(t);
  const total = t.expenses.reduce((s, e) => s + expenseHome(t, e), 0);
  const lines = [`[${t.title} 정산]`, `${fmtRange(t.startDate, t.endDate)} · ${t.travelers.length}명`, `총 지출 ${H(total)}`, '', '사람별 (결제한 돈 / 내 몫)'];
  for (const p of people) lines.push(`· ${p.name}: ${H(p.paid)} / ${H(p.share)}`);
  if (skipped.length) lines.push(`· 결제한 사람이나 나눌 사람이 없어 빠진 지출 ${skipped.length}건`);
  lines.push('');
  if (transfers.length) {
    lines.push('보낼 돈');
    for (const tr of transfers) lines.push(`· ${tr.from} → ${tr.to} ${H(tr.amount)}`);
  } else lines.push(done.length ? '모두 송금을 마쳤어요.' : '서로 보낼 돈이 없어요.');
  if (done.length) {
    lines.push('', '송금 완료');
    for (const s of done) lines.push(`· ${s.from} → ${s.to} ${H(s.amount)}`);
  }
  return lines.join('\n');
};
