/**
 * 이 기기를 쓰는 사람: 처음 접속할 때 정한 이름과 입장 코드 (기기에만 저장)
 * 새로 추가한 장소·경비·준비물·예약에 이 이름을 붙인다.
 */
import type { Trip } from '../types';

const KEY = 'trip-planner-me';

interface Me {
  name: string;
  code: string;
}

let me: Me = { name: '', code: '' };
try {
  me = { ...me, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch {
  /* 무시 */
}

export const getMe = (): Me => me;
export const setMe = (patch: Partial<Me>) => {
  me = { ...me, ...patch };
  localStorage.setItem(KEY, JSON.stringify(me));
};

type Authored = { id: string; by?: string };

const authoredLists = (t: Trip): Authored[][] => [...t.days.map((d) => d.places), t.wishlist, t.expenses, t.checklist, t.reservations];

/** prev에 없던 항목(새로 추가된 것)에 이름을 붙인다. immer 초안(draft)에도 쓸 수 있다 */
export const stampAuthors = (prev: Trip | undefined, next: Trip, name = me.name) => {
  if (!name) return;
  const known = new Set<string>();
  if (prev) for (const list of authoredLists(prev)) for (const x of list) known.add(x.id);
  for (const list of authoredLists(next)) for (const x of list) if (!x.by && !known.has(x.id)) x.by = name;
  if (!prev && !next.createdBy) next.createdBy = name;
};
