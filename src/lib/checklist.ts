/**
 * 준비물 체크: 함께 쓰기에서는 사람마다 따로 체크하고(checks[이름]), 서로 누가 뭘 챙겼는지 볼 수 있다.
 * 혼자 쓸 때는 예전처럼 항목마다 체크 하나(done).
 * who가 ''이면 혼자 쓰는 모드.
 */
import type { ChecklistItem, Trip } from '../types';

export const isChecked = (c: ChecklistItem, who: string) => (who ? !!c.checks?.[who] : c.done);

/** immer 초안(draft)에 쓴다 */
export const setChecked = (c: ChecklistItem, who: string, on: boolean) => {
  if (!who) {
    c.done = on;
    return;
  }
  if (on) (c.checks ??= {})[who] = Date.now();
  else if (c.checks) delete c.checks[who];
};

/** who가 챙길 항목: 모두가 챙길 항목 + 그 사람만의 항목 */
export const itemsFor = (t: Trip, who: string) => (who ? t.checklist.filter((c) => !c.owner || c.owner === who) : t.checklist);

export const progressOf = (t: Trip, who: string) => {
  const items = itemsFor(t, who);
  return { done: items.filter((c) => isChecked(c, who)).length, total: items.length };
};

/** 같이 준비하는 사람들: 나 → 여행자 목록 → 체크·항목에 나온 이름 ('나' 같은 자리표시 이름은 뺀다) */
export const membersOf = (t: Trip, me: string) => {
  const out: string[] = [];
  const add = (n?: string) => {
    const x = n?.trim();
    if (x && x !== '나' && !out.includes(x)) out.push(x);
  };
  add(me);
  t.travelers.forEach(add);
  for (const c of t.checklist) {
    Object.keys(c.checks || {}).forEach(add);
    add(c.owner);
  }
  return out;
};

/** 이 항목을 챙긴 사람들 (체크한 순서) */
export const checkedNames = (c: ChecklistItem) =>
  Object.entries(c.checks || {})
    .sort((a, b) => a[1] - b[1])
    .map(([n]) => n);

/** 내 이름으로 남긴 준비물 체크·'나만 챙길 항목'을 새 이름으로 옮긴다 (immer 초안에 쓴다). 바뀐 게 있으면 true */
export const moveMyChecks = (t: Trip, from: string, to: string) => {
  let changed = false;
  for (const c of t.checklist) {
    if (c.checks && from in c.checks) {
      if (!(to in c.checks)) c.checks[to] = c.checks[from];
      delete c.checks[from];
      changed = true;
    }
    if (c.owner === from) {
      c.owner = to;
      changed = true;
    }
  }
  return changed;
};
