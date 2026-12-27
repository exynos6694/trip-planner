/**
 * 일행 이름. 지출의 '결제한 사람'·'나눠 낼 사람'과 송금 기록은 이름으로 이어져 있어서,
 * 이름을 바꾸면 거기도 같이 바꾸고, 일행 목록에 없는 이름이 남으면 알려 준다.
 */
import type { Expense, Trip } from '../types';
import { getMe } from './me';

/** 새 여행의 첫 일행: 나(함께 쓰기에서 정한 이름) + 아직 이름을 모르는 동행 */
export const firstTravelers = (count: number) => Array.from({ length: Math.max(1, count) }, (_, i) => (i === 0 ? getMe().name || '나' : `동행${i}`));

/** 일행 이름을 바꾼다 (예전 이름 → 새 이름). 지출과 송금 기록에 적힌 이름까지 함께. immer 초안에 쓴다 */
export const renamePeople = (t: Trip, names: Record<string, string>) => {
  const to = (n: string) => (Object.hasOwn(names, n) ? names[n] : n);
  const hit = (n?: string) => n != null && to(n) !== n;
  if (t.travelers.some(hit)) t.travelers = [...new Set(t.travelers.map(to))];
  for (const e of t.expenses) {
    if (hit(e.paidBy)) e.paidBy = to(e.paidBy!);
    if (e.split.some(hit)) e.split = [...new Set(e.split.map(to))];
  }
  if (Array.isArray(t.settlements))
    for (const s of t.settlements) {
      if (hit(s?.from)) s.from = to(s.from);
      if (hit(s?.to)) s.to = to(s.to);
    }
};

/** 이 사람이 결제했거나 나눠 내기로 한 지출 */
export const expensesOf = (t: Trip, name: string): Expense[] => t.expenses.filter((e) => e.paidBy === name || e.split.includes(name));

/** 일행 목록에는 없는데 지출에 남아 있는 이름과 그 지출 수 */
export const strangersOf = (t: Trip): { name: string; count: number }[] => {
  const known = new Set(t.travelers);
  const names = new Set<string>();
  for (const e of t.expenses) for (const n of [e.paidBy, ...e.split]) if (n && !known.has(n)) names.add(n);
  return [...names].map((name) => ({ name, count: expensesOf(t, name).length }));
};

/** 이 사람 몫을 빼고 나머지끼리 나눈다 (같이 못 가게 된 사람). 혼자 내기로 한 지출은 일행 모두로 바꾼다. immer 초안에 쓴다 */
export const dropFromSplits = (t: Trip, name: string) => {
  for (const e of t.expenses) {
    if (!e.split.includes(name)) continue;
    const rest = e.split.filter((n) => n !== name);
    e.split = rest.length ? rest : [...t.travelers];
  }
};
