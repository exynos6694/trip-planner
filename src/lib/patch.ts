const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * 대화상자에서 내가 고친 칸만 target에 반영한다 (immer 초안에 쓸 수 있다).
 * 창을 열어 둔 사이 다른 사람이 고친 다른 칸은 그대로 남는다.
 */
export const patchChanged = <T extends object>(target: T, before: T, after: T) => {
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof T>) {
    if (same(before[k], after[k])) continue;
    if (after[k] === undefined) delete target[k];
    else target[k] = after[k];
  }
};

/** 창을 연 뒤로 내가 고친 게 있는지 */
export const isChanged = (before: object | null | undefined, after: object | null | undefined) => !same(before ?? null, after ?? null);
