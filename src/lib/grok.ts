import type { LiveCheck, LiveCheckItem, Trip } from '../types';
import { computeDay } from './schedule';
import { addDays, CATEGORY_META, diffDays, fmtMin, parseDate, today } from './utils';
import { extractJSON } from './ai';
import { serverFetch } from './sync';
import { quickLocalName } from './tabelog';

/**
 * Grok (xAI) 연동. 키는 공유 서버에만 있고, 서버가 X 검색(x_search)·웹 검색(web_search) 도구를 붙여 보낸다.
 * - 현장 체크: 하루 일정의 장소마다 최근 X 게시물·웹 소식을 찾아 휴무·공사·혼잡·행사를 미리 알려 준다.
 * - 여행 비서: 질문에 실시간 검색 결과와 출처를 붙여 답한다.
 */

export interface GrokReply {
  text: string;
  citations: string[];
  model: string;
  usd: number;
  month: { usd: number; cap: number; calls: number };
  searched: { x: number; posts: number; web: number };
}

export interface GrokRequest {
  mode: 'check' | 'chat';
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  /** X 검색 기간 (YYYY-MM-DD, to는 그 날 0시 전까지) */
  search?: { x?: boolean; web?: boolean; from?: string; to?: string };
}

export const askGrok = async (req: GrokRequest, signal?: AbortSignal): Promise<GrokReply> => {
  const r = await serverFetch('/api/grok', { method: 'POST', body: JSON.stringify(req), signal });
  const j = (await r.json().catch(() => ({}))) as Partial<GrokReply> & { error?: string };
  if (!r.ok) throw new Error(j.error || `Grok 요청 실패 (${r.status})`);
  return j as GrokReply;
};

/** 최근 30일 X 게시물 (내일 0시 전까지) */
export const recentWindow = () => ({ from: addDays(today(), -30), to: addDays(today(), 1) });

/** Grok 본문의 [[1]](url) 인용 표시를 앱 마크다운 링크 [1](url)로 */
export const tidyCitations = (text: string) => text.replace(/\[\[(\d+)\]\]\((https?:\/\/[^)\s]+)\)/g, ' [$1]($2)');

const WD = '일월화수목금토';

const CHECK_SYSTEM = `너는 한국인 여행자를 위한 현지 정보 점검원이야. x_search(X 게시물)와 web_search로 아래 장소들의 최근 소식을 찾아, 그 날 일정에 문제가 될 만한 것을 알려 줘.
찾을 것: 임시휴업, 그 요일 정기휴일, 공사·리뉴얼, 연말연시·특별 영업시간, 예약 필수·매진, 긴 대기줄, 행사·축제·혼잡, 파업·교통 장애, 날씨 경보.
- X는 현지어(일본이면 일본어 상호), 한국어, 영어로 모두 찾아. 공식 계정과 공식 사이트를 가장 믿어.
- 근거 없는 추측은 쓰지 마. 확인된 소식이 없으면 level "ok", note "특별한 소식 없음".
- level: "ok" 문제 없음 / "info" 알아두면 좋음(대기줄, 예약 권장, 붐비는 시간) / "warn" 그 날 일정에 지장(휴무, 공사, 입장 제한 등).
- note는 한국어 1~2문장으로 구체적으로(언제, 무엇이). sources는 근거 URL 최대 2개.
- 반드시 JSON만 답해: {"summary":"이 날 전체를 한 줄로","items":[{"id":"장소 id","level":"ok|info|warn","note":"...","sources":["https://..."]}]}`;

/** 하루 일정을 Grok으로 점검한다 (결과를 저장하는 건 부르는 쪽) */
export const liveCheckDay = async (trip: Trip, dayIndex: number, signal?: AbortSignal): Promise<LiveCheck> => {
  const day = trip.days[dayIndex];
  const date = addDays(trip.startDate, dayIndex);
  const stops = computeDay(trip, day, dayIndex).stops;
  if (!stops.length) throw new Error('이 날에 장소가 없어요');
  const until = diffDays(today(), date);

  const lines = stops.map((s) => {
    const p = s.place;
    const local = quickLocalName(p);
    return [
      `- id=${p.id}`,
      `${p.name}${local && local !== p.name ? ` (현지 이름: ${local})` : ''}`,
      CATEGORY_META[p.category]?.label ?? '',
      `${fmtMin(s.arrive)}~${fmtMin(s.depart)}`,
      p.address || `${p.lat},${p.lng}`,
    ].join(' | ');
  });
  const user = [
    `여행지: ${trip.destination.name}`,
    `점검할 날: ${date} (${WD[parseDate(date).getDay()]}요일). 오늘은 ${today()}, 여행까지 ${until}일.`,
    until > 14 ? '여행이 아직 멀었으니, 그 날짜에 예정된 휴무·공사·행사와 요즘 계속되는 문제(장기 휴업, 예약제 전환 등) 위주로 봐 줘.' : '',
    '장소 (id | 이름 | 분류 | 머무는 시간 | 주소):',
    ...lines,
  ]
    .filter(Boolean)
    .join('\n');

  const res = await askGrok({ mode: 'check', system: CHECK_SYSTEM, messages: [{ role: 'user', content: user }], search: recentWindow() }, signal);
  const j = extractJSON<{ summary?: string; items?: { id?: string; level?: string; note?: string; sources?: unknown }[] }>(res.text);

  const got = new Map((j.items || []).filter((i) => i && i.id).map((i) => [String(i.id), i]));
  const items: LiveCheckItem[] = stops.map(({ place }) => {
    const i = got.get(place.id);
    const level = i?.level === 'warn' || i?.level === 'info' ? i.level : 'ok';
    const sources = Array.isArray(i?.sources) ? i!.sources.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 2) : [];
    return { placeId: place.id, name: place.name, level, note: (i?.note || '특별한 소식 없음').slice(0, 300), sources };
  });

  return {
    at: Date.now(),
    date,
    summary: (j.summary || '').slice(0, 300),
    items,
    sources: res.citations.slice(0, 12),
    posts: res.searched?.posts,
    model: res.model,
  };
};
