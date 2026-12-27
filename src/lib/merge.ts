import { mergeText } from './text';

/**
 * 3-way 병합: 같은 여행을 두 사람이 동시에 고쳤을 때 (공통 조상 base, 내 것 mine, 서버 것 theirs)
 * - 객체는 키별로, id가 있는 배열(장소·일차·경비 등)은 항목별로 합친다.
 * - 같은 값을 둘 다 바꿨으면 내 것을 쓴다. 메모는 줄 단위로 합쳐 둘 다 남긴다. 한쪽이 지운 항목은 지운다(중복 방지).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

const isObj = (v: J): v is Record<string, J> => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a: J, b: J) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** 줄글로 쓰는 칸 (여행 메모, 일차 메모, 장소·지출·예약 메모) */
const TEXT_KEYS = new Set(['notes', 'note', 'memo']);
const idArray = (a: J) => Array.isArray(a) && a.length > 0 && a.every((x) => isObj(x) && typeof x.id === 'string');

export function merge3<T>(base: T, mine: T, theirs: T): T {
  return m3(base, mine, theirs) as T;
}

function m3(base: J, mine: J, theirs: J): J {
  if (mine === theirs || same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    const out: Record<string, J> = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const inM = k in mine;
      const inT = k in theirs;
      if (inM && inT) {
        const text = TEXT_KEYS.has(k) && typeof mine[k] === 'string' && typeof theirs[k] === 'string';
        out[k] = text ? mergeText(typeof b[k] === 'string' ? b[k] : '', mine[k], theirs[k]) : m3(b[k], mine[k], theirs[k]);
      }
      // 한쪽에만 있는 키: 상대가 지웠는데 내가(또는 상대가) 바꾸지 않았다면 지운 쪽을 따른다
      else if (inM) {
        if (!(k in b && same(b[k], mine[k]))) out[k] = mine[k];
      } else if (!(k in b && same(b[k], theirs[k]))) out[k] = theirs[k];
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs) && (idArray(mine) || idArray(theirs) || idArray(base))) {
    return mergeById(Array.isArray(base) ? base : [], mine, theirs);
  }
  return mine;
}

function mergeById(base: J[], mine: J[], theirs: J[]): J[] {
  const B = new Map(base.map((x) => [x.id, x]));
  const M = new Map(mine.map((x) => [x.id, x]));
  const T = new Map(theirs.map((x) => [x.id, x]));
  const common = new Set([...B.keys()].filter((id) => M.has(id) && T.has(id)));
  const seq = (a: J[]) => a.map((x) => x.id).filter((id: string) => common.has(id)).join('|');
  // 내가 순서를 바꿨으면 내 순서, 아니면 서버 순서를 기준으로
  const mineMoved = seq(mine) !== seq(base);
  const [primary, secondary] = mineMoved ? [mine, theirs] : [theirs, mine];

  const ids: string[] = [];
  for (const x of primary) {
    const inBoth = M.has(x.id) && T.has(x.id);
    if (inBoth || !B.has(x.id)) ids.push(x.id); // 양쪽에 있거나 새로 추가된 것. 한쪽이 지운 것은 뺀다
  }
  secondary.forEach((x, i) => {
    if (ids.includes(x.id) || B.has(x.id)) return; // 다른 쪽에서 새로 추가된 것만 끼워 넣는다
    const prev = i > 0 ? secondary[i - 1].id : null;
    const at = prev ? ids.indexOf(prev) : -1;
    ids.splice(prev ? (at >= 0 ? at + 1 : ids.length) : 0, 0, x.id);
  });

  return ids.map((id) => {
    const m = M.get(id);
    const t = T.get(id);
    if (m && t) return m3(B.get(id), m, t);
    return m ?? t;
  });
}

/** 실행취소: after(내 변경 직후)를 기준으로, snapshot(내 변경 전)과 지금 모습을 합친다. 경로 캐시·대화는 지금 것을 유지 */
export const undoMerge = <T extends { legs: Record<string, unknown>; chat: unknown[]; updatedAt: number }>(snapshot: T, after: T, current: T): T => {
  const merged = merge3(after, snapshot, current);
  return { ...merged, legs: { ...merged.legs, ...current.legs }, chat: current.chat, updatedAt: Date.now() };
};
