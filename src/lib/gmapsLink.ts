/**
 * 구글 지도 링크 읽기: 주소(URL)에 적힌 이름·좌표·장소 번호만 쓴다. 구글 API를 부르지 않으므로 요금이 없다.
 *
 * 휴대폰 앱의 '공유'로 만든 링크에는 좌표가 없고 `0x6000e0cd5c283afd:0xf01d07d5ca11e41` 같은 장소 번호만 있다.
 * - 앞뒤 번호를 합치면 구글 장소 ID(ChIJ…)가 되고, 그 ID로 같은 장소를 정확히 다시 열 수 있다.
 * - 앞쪽 번호는 구글의 지도 칸 번호(S2 cell)라 대략의 위치를 알 수 있다. 대개 100m 안팎이지만 가끔 1~2km 어긋난다.
 */
import type { LatLng } from './geo';

export interface GmapsLink {
  /** place: 장소 하나, dir: 길찾기, list: 저장한 목록·내 지도, view: 장소가 없는 지도 화면 */
  kind: 'place' | 'dir' | 'list' | 'view';
  name?: string;
  /** 이름 뒤에 붙어 온 주소 */
  address?: string;
  pos?: LatLng;
  /** 좌표가 대략의 값이라 이름으로 다시 찾아보는 게 좋은지 */
  rough?: boolean;
  /** 구글 장소 ID (ChIJ…) */
  placeId?: string;
  /** 장소 ID를 만들 수 없을 때, 그 장소를 다시 여는 주소 */
  mapsUrl?: string;
}

/* ---------------- 글에서 링크 찾기 ---------------- */

const G_TLD = String.raw`(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})`;
const LINK_RE = new RegExp(
  String.raw`(?:https?:\/\/)?(?:` +
    // 줄인 주소: 뒤에 한글이 바로 붙어 있어도 거기서 끊는다
    String.raw`(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|share\.google)\/[\w-]+(?:\?[\w=&%.,-]*)?` +
    String.raw`|maps\.google\.${G_TLD}\/[^\s<>"]*` +
    String.raw`|(?:www\.)?google\.${G_TLD}\/(?:maps|search)[^\s<>"]*` +
    String.raw`)`,
  'gi',
);

export interface FoundLink {
  url: string;
  /** 링크와 함께 온 글에서 장소 이름으로 보이는 줄 (휴대폰 공유는 "이름 + 링크"로 온다) */
  hint?: string;
}

/** 이름일 리 없는 줄: 전화번호, 우편번호로 시작하는 주소, 다른 링크 */
const notName = (s: string) => !s || s.length > 80 || /^[+\d][\d\s()-]{5,}$/.test(s) || /^〒/.test(s) || /https?:\/\//i.test(s);

/** 글에 들어 있는 구글 지도 링크를 모두 찾는다 (최대 max개, 같은 링크는 한 번만) */
export const findMapsLinks = (text: string, max = 10): FoundLink[] => {
  const out: FoundLink[] = [];
  let from = 0;
  for (const m of text.matchAll(LINK_RE)) {
    // "notgoogle.com/maps"처럼 다른 주소의 뒷부분이 걸린 경우
    if (!/^http/i.test(m[0]) && /[\w./-]/.test(text[m.index - 1] ?? '')) continue;
    const before = text.slice(from, m.index);
    from = m.index + m[0].length;
    const raw = m[0].replace(/[)\]}>,.。、'"”’]+$/, '');
    const url = /^https?:\/\//i.test(raw) ? raw.replace(/^http:/i, 'https:') : `https://${raw}`;
    if (out.some((x) => x.url === url)) continue;
    const hint = before
      .split(/\r?\n/)
      .map((s) => s.replace(/[\s:·\-–—]+$/, '').trim())
      .find((s) => !notName(s));
    out.push({ url, ...(hint ? { hint } : {}) });
    if (out.length >= max) break;
  }
  return out;
};

/** 어디로 가는지 열어 봐야 아는 줄인 주소인지 */
export const isShortLink = (url: string) => /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl|g\.co|share\.google)\//i.test(url);

/* ---------------- S2 cell → 좌표 ---------------- */

// 힐베르트 곡선에서 (방향, 순서) → (i, j)
const POS_TO_IJ = [
  [0, 1, 3, 2],
  [0, 2, 3, 1],
  [3, 2, 0, 1],
  [3, 1, 0, 2],
];
const POS_TO_ORIENTATION = [1, 0, 0, 3];

/** S2 cell 번호(64비트)의 한가운데 좌표. 올바른 번호가 아니면 null */
export const cellToLatLng = (id: bigint): LatLng | null => {
  const face = Number(id >> 61n);
  const lsb = id & -id;
  if (face > 5 || lsb === 0n) return null;
  // 맨 아래 1비트의 자리로 칸의 크기(단계)를 안다. 짝수 자리가 아니면 S2 번호가 아니다
  const low = lsb.toString(2).length - 1;
  if (low % 2 || low > 60) return null;
  const level = 30 - low / 2;
  let i = 0;
  let j = 0;
  let o = face & 1;
  for (let k = 1; k <= level; k++) {
    const bits = Number((id >> BigInt(61 - 2 * k)) & 3n);
    const ij = POS_TO_IJ[o][bits];
    i = i * 2 + (ij >> 1);
    j = j * 2 + (ij & 1);
    o ^= POS_TO_ORIENTATION[bits];
  }
  const uv = (x: number) => {
    const s = (x + 0.5) / 2 ** level;
    return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3;
  };
  const u = uv(i);
  const v = uv(j);
  const [x, y, z] = [
    [1, u, v],
    [-u, 1, v],
    [-u, -v, 1],
    [-1, -v, -u],
    [v, -1, -u],
    [v, u, -1],
  ][face];
  const deg = 180 / Math.PI;
  return { lat: Math.atan2(z, Math.hypot(x, y)) * deg, lng: Math.atan2(y, x) * deg };
};

/** 장소 번호 두 개 → 구글 장소 ID (ChIJ + 두 번호를 작은 자리부터 적은 것) */
export const placeIdOf = (cell: bigint, cid: bigint) => {
  const bytes = [0x0a, 0x12, 0x09];
  const push = (n: bigint) => {
    for (let i = 0n; i < 64n; i += 8n) bytes.push(Number((n >> i) & 0xffn));
  };
  push(cell);
  bytes.push(0x11);
  push(cid);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/* ---------------- 이름·주소·좌표 조각 ---------------- */

const decode = (s: string) => {
  const t = s.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(t).trim();
  } catch {
    return t.trim();
  }
};

const okPos = (lat: number, lng: number): LatLng | undefined =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : undefined;

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PAIR_RE = new RegExp(String.raw`^(?:loc:)?\s*${NUM}\s*,\s*${NUM}(?:\s*\((.+)\))?$`);
const NAMED_PAIR_RE = new RegExp(String.raw`^(.+?)@${NUM},${NUM}$`);
const DMS_RE = /^(\d{1,3})°(\d{1,2})['′](\d{1,2}(?:\.\d+)?)["″]\s*([NS])\s+(\d{1,3})°(\d{1,2})['′](\d{1,2}(?:\.\d+)?)["″]\s*([EW])$/i;
const PLUS_CODE_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}(?:,?\s+|$)/i;

/** "34.68,135.52", "34.68,135.52(이름)", "이름@34.68,135.52", 도분초 표기 */
const readPos = (s: string): { pos?: LatLng; name?: string } | null => {
  let m = s.match(PAIR_RE);
  if (m) return { pos: okPos(+m[1], +m[2]), name: m[3]?.trim() };
  m = s.match(NAMED_PAIR_RE);
  if (m) return { pos: okPos(+m[2], +m[3]), name: m[1].trim() };
  m = s.match(DMS_RE);
  if (!m) return null;
  const deg = (d: string, mi: string, se: string) => +d + +mi / 60 + +se / 3600;
  return { pos: okPos(deg(m[1], m[2], m[3]) * (/s/i.test(m[4]) ? -1 : 1), deg(m[5], m[6], m[7]) * (/w/i.test(m[8]) ? -1 : 1)) };
};

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s·・\-–—'’"“”()[\],.]/g, '');
/** 두 이름이 같은 곳을 가리키는지 (한쪽이 다른 쪽을 품고 있으면 같다고 본다) */
export const sameName = (a: string, b: string) => {
  const x = plain(a);
  const y = plain(b);
  return x.length > 1 && y.length > 1 && (x.includes(y) || y.includes(x));
};

/** 주소가 먼저 나오는 표기 (일본어·한국어 구글 지도) */
const ADDRESS_FIRST_RE = /^(?:(?:일본|日本|Japan)[\s、,]*)?〒\s?\d{3}-?\d{4}|^대한민국\s/;
const COUNTRY_RE = /일본|日本|Japan|대한민국|한국|Korea|대만|台灣|Taiwan|태국|Thailand|베트남|Vietnam|중국|China|홍콩|Hong Kong|싱가포르|Singapore|프랑스|France|이탈리아|Italy|스페인|Spain|미국|USA|United/i;

/** 구글 링크의 "이름, 주소"를 이름과 주소로 나눈다. hint는 함께 공유된 글의 이름 */
export const splitName = (raw: string, hint?: string): { name?: string; address?: string } => {
  const s = raw.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  if (!s) return {};
  const tidy = (x: string) => x.replace(/^[\s,、·\-–]+|[\s,、·\-–]+$/g, '') || undefined;
  if (hint && s.length > hint.length) {
    if (s.startsWith(hint)) return { name: hint, address: tidy(s.slice(hint.length)) };
    if (s.endsWith(hint)) return { name: hint, address: tidy(s.slice(0, -hint.length)) };
  }
  if (ADDRESS_FIRST_RE.test(s)) {
    // "〒540-0002 大阪府大阪市中央区大阪城1−1 大阪城": 번지가 끝난 뒤가 이름
    const words = s.split(/\s+/);
    let last = 0;
    words.forEach((w, i) => {
      if (/\d/.test(w)) last = i;
    });
    const name = words.slice(last + 1).join(' ');
    return name ? { name, address: words.slice(0, last + 1).join(' ') } : { name: tidy(s.replace(/^.*?〒\s?\d{3}-?\d{4}\s*/, '')), address: s };
  }
  const cut = s.search(/[,、]\s*/);
  if (cut > 0) {
    const rest = tidy(s.slice(cut)) ?? '';
    if (/\d|〒/.test(rest) || COUNTRY_RE.test(rest) || /[,、]/.test(rest)) return { name: s.slice(0, cut).trim(), address: rest };
  }
  return { name: s };
};

/* ---------------- 주소(URL) 읽기 ---------------- */

const last = (s: string, re: RegExp) => [...s.matchAll(re)].pop();
const G_HOST_RE = new RegExp(`^(?:(?:www|maps|consent)\\.)?google\\.${G_TLD}$`, 'i');

/** 긴 구글 지도 주소를 읽는다. 구글 지도 주소가 아니면 null */
export const parseMapsUrl = (raw: string, hint?: string, depth = 0): GmapsLink | null => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!G_HOST_RE.test(url.hostname) || depth > 3) return null;
  const qs = url.searchParams;
  // 유럽 쿠키 동의 화면이나 이동용 주소에 감싸여 온 링크
  const inner = url.hostname.startsWith('consent.') ? qs.get('continue') : url.pathname === '/url' ? qs.get('url') || qs.get('q') : null;
  if (inner) return parseMapsUrl(inner, hint, depth + 1);

  const web = url.pathname === '/search';
  if (!web && !url.hostname.startsWith('maps.') && !url.pathname.startsWith('/maps')) return null;

  const [path, data = ''] = url.pathname.replace(/^\/maps(?=\/|$)/, '').split('/data=');
  const tokens = decode(data) + (qs.get('pb') ?? '');
  if (/^\/dir(?:\/|$)/.test(path) || qs.has('daddr') || qs.has('saddr')) return { kind: 'dir' };
  if (/^\/(?:placelists|d)(?:\/|$)/.test(path) || /!11m\d+!2s/.test(tokens)) return { kind: 'list' };

  /* 장소 번호 */
  const out: GmapsLink = { kind: 'place' };
  const ids = (qs.get('ftid') ?? last(tokens, /!1s(0x[0-9a-f]+:0x[0-9a-f]+)/gi)?.[1] ?? '').match(/^0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})$/i);
  const cell = ids ? BigInt(`0x${ids[1]}`) : 0n;
  let cid = ids ? BigInt(`0x${ids[2]}`) : 0n;
  const rawCid = qs.get('cid') ?? qs.get('ludocid');
  if (!cid && rawCid && /^\d{1,20}$/.test(rawCid)) cid = BigInt(rawCid);
  const q = (qs.get('q') ?? qs.get('query') ?? '').trim();
  const givenId = qs.get('query_place_id') ?? q.match(/^place_id:([\w-]+)$/)?.[1] ?? last(tokens, /!(?:1|19)s(ChIJ[\w-]+)/g)?.[1];
  if (givenId) out.placeId = givenId;
  else if (cell && cid) out.placeId = placeIdOf(cell, cid);
  else if (cid) out.mapsUrl = `https://maps.google.com/?cid=${cid}`;

  /* 이름과 좌표 */
  const seg = path.match(/^\/(?:preview\/)?(?:place|search)\/([^/@][^/]*)/)?.[1];
  let label = seg ? decode(seg) : /^place_id:/.test(q) ? '' : q;
  const inLabel = readPos(label);
  if (inLabel) label = inLabel.name ?? '';
  // 이름 없는 핀은 "MGPG+W8 오사카" 같은 플러스 코드만 온다. 진짜 장소면 코드 뒤가 이름이다
  const code = label.match(PLUS_CODE_RE)?.[0];
  if (code) {
    if (out.placeId) label = label.slice(code.length);
    else {
      out.address = label;
      label = '';
    }
  }
  const { name, address } = splitName(label, hint);
  if (name) out.name = name;
  else if (hint) out.name = hint;
  if (address) out.address = address;

  const pin = last(tokens, /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g);
  const exact = (pin && okPos(+pin[1], +pin[2])) || inLabel?.pos;
  if (exact) out.pos = exact;
  else {
    const at = url.pathname.match(/\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const ll = readPos(qs.get('ll') ?? qs.get('sll') ?? qs.get('center') ?? '');
    const pos = (cell ? cellToLatLng(cell) : null) ?? ll?.pos ?? (at ? okPos(+at[1], +at[2]) : undefined);
    if (pos) Object.assign(out, { pos, rough: true });
  }

  // 이름도, 정확한 좌표도, 장소 번호도 없으면 지도 화면만 공유한 것
  if (!label && !exact && !out.placeId && !out.mapsUrl) return { kind: 'view', ...(out.pos ? { pos: out.pos } : {}) };
  return out;
};
