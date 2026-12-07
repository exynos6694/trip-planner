import type { Place, PlaceCategory, TravelMode, Trip } from '../types';
import { computeDay } from './schedule';
import { CATEGORY_META, fmtDate, fmtMin, fmtMoney, addDays, diffDays } from './utils';
import { defaultDurationFor, textSearch } from './google';
import { googleOn } from './places';
import { gAllow } from './gquota';
import { lookupDetails, photonSearch, wikiInfo } from './osm';
import { haversine, type LatLng } from './geo';
import { makePlace } from './trip';

const CATS = Object.keys(CATEGORY_META).join('|');

export interface AIPlace {
  name: string;
  /** 현지어 표기 (무료 지도 검색용) */
  local?: string;
  query?: string;
  category?: string;
  time?: string | null;
  duration?: number;
  memo?: string;
  cost?: number;
  lat?: number;
  lng?: number;
  day?: number;
  /** 바로 앞 장소에서 오는 방법 */
  move?: string | null;
  moveMin?: number;
  moveMode?: string | null;
}

export interface AIItinerary {
  title?: string;
  summary?: string;
  days: { title?: string; places: AIPlace[] }[];
  tips?: string[];
  packing?: string[];
}

export const PLACE_JSON_SPEC = `{
  "name": "장소 이름 (한국어로, 한국 여행자에게 통용되는 이름)",
  "local": "현지어 공식 표기 (예: 大阪城, 一蘭 道頓堀店本館). 지도 검색에 씀",
  "query": "지도 검색어 (장소명 + 도시명, 영문 또는 현지어)",
  "category": "${CATS} 중 하나",
  "time": "HH:MM 또는 null (식사·예약처럼 시간이 중요한 경우만)",
  "duration": 머무는 시간(분, 숫자),
  "memo": "한두 문장 추천 이유나 팁 (한국어)",
  "cost": 1인 예상 비용(현지 통화 숫자, 모르면 0),
  "lat": 위도(숫자, 소수점 4자리), "lng": 경도(숫자, 소수점 4자리),
  "move": "바로 앞 장소에서 여기까지 가는 방법 한 줄. 대중교통이면 노선·타는 역→내리는 역·환승·대략 요금 (예: 🚇 미도스지선 난바→우메다 4정거장 · 240엔). 가까우면 '🚶 도보 8분'. 그날 첫 장소면 null",
  "moveMin": 앞 장소에서 오는 데 걸리는 시간(분, 숫자, 대기 포함. 첫 장소면 0),
  "moveMode": "WALK|TRANSIT|DRIVE|BICYCLE 중 하나 (첫 장소면 null)"
}`;

export interface PlannerInput {
  destination: string;
  startDate: string;
  endDate: string;
  travelers: number;
  styles: string[];
  pace: string;
  budget: string;
  extra: string;
  currency: string;
  hotel?: string;
}

export const plannerPrompt = (i: PlannerInput) => {
  const n = diffDays(i.startDate, i.endDate) + 1;
  const system = `당신은 세계 각지를 잘 아는 한국인 여행 플래너입니다. 실제로 존재하고 현재 영업 중인 장소만 추천하고, 동선이 효율적이도록 하루 일정은 가까운 지역끼리 묶습니다. 이동시간, 식사 시간(점심 11:30~13:30, 저녁 18:00~20:00), 영업시간과 휴무일을 고려합니다.`;
  const user = `다음 조건으로 ${n}일 여행 일정을 짜 주세요.

- 목적지: ${i.destination}
- 날짜: ${i.startDate} ~ ${i.endDate} (${Array.from({ length: n }, (_, k) => fmtDate(addDays(i.startDate, k))).join(', ')})
- 인원: ${i.travelers}명
- 여행 스타일: ${i.styles.join(', ') || '자유'}
- 일정 강도: ${i.pace}
- 예산 수준: ${i.budget}
- 현지 통화: ${i.currency}
${i.hotel ? `- 숙소: ${i.hotel}\n` : ''}${i.extra ? `- 추가 요청: ${i.extra}\n` : ''}
아래 JSON 형식으로만 답하세요.
{
  "title": "여행 제목 (짧고 감성적으로)",
  "summary": "전체 일정 요약 2~3문장",
  "days": [
    { "title": "그날의 테마", "places": [ ${PLACE_JSON_SPEC} ] }
  ],
  "tips": ["현지에서 유용한 팁 5개 내외"],
  "packing": ["이 여행에 특별히 챙길 준비물 5~10개"]
}
days 배열은 정확히 ${n}개여야 하고, 하루에 장소 ${i.pace.includes('여유') ? '3~5' : i.pace.includes('빡빡') ? '6~8' : '4~6'}개(식사 포함)를 방문 순서대로 넣으세요.`;
  return { system, user };
};

/** 여행 요약 (채팅 컨텍스트용) */
export const tripContext = (t: Trip) => {
  const lines: string[] = [];
  lines.push(`여행: ${t.title}`);
  lines.push(`목적지: ${t.destination.name}${t.destination.address ? ` (${t.destination.address})` : ''}`);
  lines.push(`기간: ${t.startDate} ~ ${t.endDate}, 여행자: ${t.travelers.join(', ')} (${t.travelers.length}명)`);
  lines.push(`기본 이동수단: ${t.defaultMode}, 현지 통화: ${t.localCurrency}`);
  if (t.budget) lines.push(`예산: ${fmtMoney(t.budget, t.homeCurrency)}`);
  t.days.forEach((d, i) => {
    const sch = computeDay(t, d, i);
    lines.push(`\n[${i + 1}일차 ${fmtDate(addDays(t.startDate, i))}${d.title ? ` · ${d.title}` : ''}] 시작 ${d.startTime}`);
    if (!sch.stops.length) lines.push('  (아직 일정 없음)');
    sch.stops.forEach((s, k) => {
      const p = s.place;
      lines.push(
        `  ${k + 1}. ${fmtMin(s.arrive)}-${fmtMin(s.depart)} ${p.name} [${CATEGORY_META[p.category].label}]${p.address ? ` · ${p.address}` : ''}${p.memo ? ` · 메모: ${p.memo}` : ''}${s.warnings.length ? ` · ⚠ ${s.warnings.join('; ')}` : ''}`,
      );
      if (s.leg) lines.push(`     → ${s.leg.mode} ${Math.round(s.leg.durationSec / 60)}분${s.leg.note ? ` (${s.leg.note.text})` : ''}`);
    });
  });
  if (t.wishlist.length) lines.push(`\n가고 싶은 곳(미배정): ${t.wishlist.map((p) => p.name).join(', ')}`);
  if (t.reservations.length)
    lines.push(`\n예약: ${t.reservations.map((r) => `${r.title}${r.start ? ` (${r.start.replace('T', ' ')})` : ''}`).join(', ')}`);
  if (t.notes) lines.push(`\n메모: ${t.notes.slice(0, 500)}`);
  return lines.join('\n');
};

export const chatSystem = (t: Trip) => `당신은 사용자의 여행을 돕는 친절하고 유능한 한국어 여행 비서입니다. 오늘 날짜는 ${new Date().toISOString().slice(0, 10)}입니다.
아래는 사용자가 지금 계획 중인 여행 정보입니다.

<trip>
${tripContext(t)}
</trip>

답변 규칙:
- 한국어로, 핵심부터 간결하게. 필요하면 짧은 목록과 **굵은 글씨**를 쓰세요.
- 실제 존재하는 장소만 추천하세요. 확실하지 않은 정보(가격, 영업시간)는 "확인 필요"라고 표시하세요.
- 장소를 추천할 때는 사용자가 버튼으로 바로 일정에 추가할 수 있도록, 답변 마지막에 아래 형식의 코드블록을 붙이세요. day는 넣을 일차(1부터), 모르면 0.
\`\`\`places
[{"name":"장소명","query":"구글지도 검색어","category":"${CATS}","day":1,"duration":60,"memo":"추천 이유","lat":0,"lng":0}]
\`\`\`
- 장소 추천이 아닌 답변에는 위 코드블록을 넣지 마세요.`;

export const QUICK_PROMPTS = [
  '이 일정 동선과 시간 배분을 점검해줘',
  '근처에 현지인 맛집 추천해줘',
  '비 오는 날 대체 일정 짜줘',
  '빈 날짜 일정 채워줘',
  '꼭 알아야 할 현지 팁과 주의사항',
  '예상 경비를 항목별로 계산해줘',
  '현지어 필수 회화 10개',
];

export const packingPrompt = (t: Trip, weather: string) => ({
  system: '당신은 꼼꼼한 여행 준비물 전문가입니다.',
  user: `${t.destination.name}로 ${t.startDate}~${t.endDate} (${t.days.length}일) 여행을 갑니다. 인원 ${t.travelers.length}명.
${weather ? `예상 날씨: ${weather}\n` : ''}일정: ${t.days.map((d, i) => `${i + 1}일차 ${d.places.map((p) => p.name).join(', ') || '미정'}`).join(' / ')}

이미 있는 항목: ${t.checklist.map((c) => c.text).join(', ')}

이 여행에 맞춰 추가로 챙기면 좋은 준비물을 제안하세요. 이미 있는 항목과 겹치지 않게.
JSON으로만: {"items":[{"group":"필수 서류|전자기기|의류|세면용품|상비약|기타 중 하나","text":"항목 (짧게, 필요하면 괄호로 이유)"}]}`,
});

export const fillDayPrompt = (t: Trip, dayIndex: number, request: string) => ({
  system: `당신은 여행 플래너입니다. 실제 존재하는 장소만 추천하고 동선을 효율적으로 짭니다.\n\n<trip>\n${tripContext(t)}\n</trip>`,
  user: `${dayIndex + 1}일차(${fmtDate(addDays(t.startDate, dayIndex))}) 일정을 ${
    t.days[dayIndex].places.length ? '기존 장소를 유지하면서 빈 시간을 채우도록' : '새로'
  } 짜 주세요. ${request ? `요청: ${request}` : ''}
기존 장소는 다시 넣지 말고, 추가할 장소만 방문 순서대로 주세요. JSON으로만:
{"title":"그날의 테마","places":[${PLACE_JSON_SPEC}]}`,
});

/* ---------- AI 장소 → 실제 장소 (구글 검색으로 좌표 확인) ---------- */

const normCategory = (c?: string): PlaceCategory =>
  (c && c in CATEGORY_META ? c : 'etc') as PlaceCategory;

const MODES: TravelMode[] = ['WALK', 'TRANSIT', 'DRIVE', 'BICYCLE'];

/** AI가 준 이동 안내 → Place.aiMove (일정에 넣은 뒤 absorbMoves 로 구간 안내가 됨) */
const moveOf = (ap: AIPlace): Place['aiMove'] | undefined => {
  if (!ap.move || typeof ap.move !== 'string') return undefined;
  const mode = MODES.includes(ap.moveMode as TravelMode) ? (ap.moveMode as TravelMode) : undefined;
  const min = typeof ap.moveMin === 'number' && ap.moveMin > 0 ? Math.round(ap.moveMin) : undefined;
  return { text: ap.move.trim(), min, mode };
};

const validCoord = (ap: AIPlace) =>
  typeof ap.lat === 'number' && typeof ap.lng === 'number' && Number.isFinite(ap.lat) && Number.isFinite(ap.lng) && (ap.lat !== 0 || ap.lng !== 0);

export const resolveAIPlace = async (ap: AIPlace, near: LatLng, defaultDuration = 60): Promise<Place | null> => {
  const category = normCategory(ap.category);
  const base = {
    memo: ap.memo || undefined,
    fixedTime: ap.time && /^\d{1,2}:\d{2}$/.test(ap.time) ? ap.time.padStart(5, '0') : undefined,
    cost: typeof ap.cost === 'number' && ap.cost > 0 ? ap.cost : undefined,
    aiMove: moveOf(ap),
  };
  const duration = typeof ap.duration === 'number' && ap.duration > 0 ? ap.duration : defaultDurationFor(category, defaultDuration);
  const aiPos = validCoord(ap) && haversine({ lat: ap.lat!, lng: ap.lng! }, near) < 300000 ? { lat: ap.lat!, lng: ap.lng! } : null;

  if (googleOn() && (await gAllow('text'))) {
    try {
      const results = await textSearch(ap.query || ap.name, near, 3);
      // 목적지에서 너무 먼 결과(동명이인 장소)는 거른다
      const good = results.find((r) => haversine(r, near) < 150000) ?? null;
      if (good) {
        return { ...good, ...base, category: good.category === 'etc' ? category : good.category, duration };
      }
    } catch (e) {
      console.warn('장소 검색 실패', ap.name, e);
    }
  } else {
    // 무료 지도: 현지어 이름으로 OpenStreetMap에서 찾아 정확한 좌표를 쓴다
    const anchor = aiPos ?? near;
    const limit = aiPos ? 3000 : 30000;
    for (const q of [ap.local, ap.query, ap.name].filter((x): x is string => !!x && x.trim().length > 0)) {
      try {
        const res = await photonSearch(q, anchor, 5);
        const good = res.find((r) => haversine(r, anchor) < limit);
        if (good) {
          return {
            ...good,
            name: ap.name || good.name,
            summary: good.name !== ap.name ? good.name : undefined,
            ...base,
            // 여행 계획에는 AI가 붙인 분류(예: 시장=맛집)가 더 알맞다
            category: ap.category && ap.category in CATEGORY_META ? category : good.category,
            duration,
          };
        }
      } catch (e) {
        console.warn('무료 장소 검색 실패', q, e);
        break;
      }
    }
  }
  if (aiPos) return makePlace({ name: ap.name, lat: aiPos.lat, lng: aiPos.lng, category, summary: ap.local && ap.local !== ap.name ? ap.local : undefined, ...base }, duration);
  return null;
};

/** 무료 지도: 찾은 장소들의 영업시간·주소를 한 번에 채우고, 명소는 사진도 */
const fillFreeDetails = async (list: (Place | null)[]) => {
  const withId = list.filter((p): p is Place => !!p?.osmId);
  if (!withId.length) return list;
  try {
    const det = await lookupDetails(withId.map((p) => p.osmId!));
    const photoJobs: Promise<void>[] = [];
    const out = list.map((p) => {
      if (!p?.osmId) return p;
      const d = det.get(p.osmId);
      if (!d) return p;
      // AI가 붙인 한국어 이름·메모는 유지하고 영업시간·연락처만 가져온다
      const merged: Place = { ...p, address: d.address || p.address, hours: d.hours, periods: d.periods, website: d.website, phone: d.phone };
      return merged;
    });
    // 명소 사진 (위키) — 최대 12곳
    out
      .filter((p): p is Place => !!p?.osmId && (p.category === 'sight' || p.category === 'activity'))
      .slice(0, 12)
      .forEach((p) => {
        const qid = det.get(p.osmId!)?.wikidata;
        if (!qid) return;
        photoJobs.push(
          wikiInfo(qid)
            .then((w) => {
              if (w.photoUrl) p.photoUrl = w.photoUrl;
            })
            .catch(() => undefined),
        );
      });
    await Promise.all(photoJobs);
    return out;
  } catch {
    return list;
  }
};

/** 여러 장소를 병렬(동시 3개)로 확인 */
export const resolveMany = async (
  items: AIPlace[],
  near: LatLng,
  onProgress?: (done: number, total: number) => void,
  defaultDuration = 60,
) => {
  const out: (Place | null)[] = new Array(items.length).fill(null);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await resolveAIPlace(items[i], near, defaultDuration);
      onProgress?.(++done, items.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  // 무료 검색으로 찾은 장소(osmId 있음)만 영업시간·사진을 채운다
  return fillFreeDetails(out);
};

/** 채팅 응답의 ```places 블록 파싱 */
export const parsePlacesBlocks = (text: string): { clean: string; places: AIPlace[] } => {
  const places: AIPlace[] = [];
  const clean = text.replace(/```places\s*([\s\S]*?)(```|$)/g, (_, body: string) => {
    try {
      const arr = JSON.parse(body.trim());
      if (Array.isArray(arr)) places.push(...arr.filter((x) => x && typeof x.name === 'string'));
    } catch {
      /* 스트리밍 중 미완성 */
    }
    return '';
  });
  return { clean: clean.trim(), places };
};
