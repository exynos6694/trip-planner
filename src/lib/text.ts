/**
 * 여러 사람이 같은 글(메모)을 동시에 고쳤을 때 둘 다 남기는 병합.
 * 줄 단위로 바뀐 자리를 찾아, 서로 다른 자리를 고쳤으면 둘 다 반영하고 같은 자리를 고쳤으면 내 글 아래에 상대가 새로 쓴 줄을 붙인다.
 */

/** a → b로 바뀐 자리: a의 [from, to) 줄이 b의 [from, bTo) 줄로 바뀌었다 */
const span = (a: string[], b: string[]) => {
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from++;
  let tail = 0;
  while (tail < a.length - from && tail < b.length - from && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { from, to: a.length - tail, bTo: b.length - tail };
};

export const mergeText = (base: string, mine: string, theirs: string): string => {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const [b, m, t] = [base, mine, theirs].map((s) => (s === '' ? [] : s.split('\n')));
  const x = span(b, m);
  const y = span(b, t);
  const mid = (l: string[], s: { from: number; bTo: number }) => l.slice(s.from, s.bTo);
  // 내가 고친 자리가 상대가 고친 자리보다 완전히 위(또는 아래)면 둘 다 그대로 넣는다
  if (x.to < y.from || (x.to === y.from && x.from < y.from)) {
    return [...b.slice(0, x.from), ...mid(m, x), ...b.slice(x.to, y.from), ...mid(t, y), ...b.slice(y.to)].join('\n');
  }
  if (y.to < x.from || (y.to === x.from && y.from < x.from)) {
    return [...b.slice(0, y.from), ...mid(t, y), ...b.slice(y.to, x.from), ...mid(m, x), ...b.slice(x.to)].join('\n');
  }
  // 같은 자리를 고쳤으면 내 글을 살리고, 상대가 새로 쓴 줄 중 내 글에 없는 것을 그 아래에 붙인다
  const had = new Set([...b, ...m]);
  const extra = mid(t, y).filter((line) => line.trim() && !had.has(line));
  const end = x.bTo;
  return [...m.slice(0, end), ...extra, ...m.slice(end)].join('\n');
};
