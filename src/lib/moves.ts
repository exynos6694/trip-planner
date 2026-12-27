/**
 * AI 이동 안내: 무료 지도에는 대중교통 경로가 없으므로, AI가 알려 준
 * "어떤 노선을 타고 몇 분" 정보를 구간마다 저장해 일정 시간 계산에 쓴다.
 */
import type { Trip, TravelMode } from '../types';
import { noteKey, modeOf } from './schedule';
import { addDays, fmtDate } from './utils';

const MODES: TravelMode[] = ['WALK', 'TRANSIT', 'DRIVE', 'BICYCLE'];

const setNote = (t: Trip, dayIndex: number, k: number, text: string, mode: TravelMode | undefined, min?: number) => {
  const d = t.days[dayIndex];
  const a = d?.places[k];
  const b = d?.places[k + 1];
  if (!a || !b || !text) return false;
  const m = mode && MODES.includes(mode) ? mode : modeOf(t, a);
  // AI가 고른 이동수단으로 바꾼다 (가까우면 도보 등)
  if (m !== modeOf(t, a)) a.modeToNext = m === t.defaultMode ? undefined : m;
  t.legNotes ??= {};
  t.legNotes[noteKey(a, b)] = { text: text.trim(), mode: m, min: min && min > 0 ? Math.round(min) : undefined, at: Date.now() };
  return true;
};

/** 일정에 막 들어간 장소의 aiMove(앞 장소에서 오는 방법)를 구간 안내로 옮긴다. immer 레시피 안에서 호출 */
export const absorbMoves = (t: Trip) => {
  t.days.forEach((d, di) => {
    d.places.forEach((p, k) => {
      if (!p.aiMove) return;
      const mv = p.aiMove;
      delete p.aiMove;
      if (k > 0 && mv.text) setNote(t, di, k - 1, mv.text, mv.mode, mv.min);
    });
  });
  for (const p of t.wishlist) delete p.aiMove;
};

export interface AIMoveItem {
  from: number;
  to?: number;
  mode?: string;
  min?: number;
  text?: string;
}

export const movesPrompt = (t: Trip, dayIndex: number) => {
  const d = t.days[dayIndex];
  const list = d.places
    .map((p, i) => `${i + 1}. ${p.name}${p.summary && p.summary.length < 40 ? ` (${p.summary})` : ''} @ ${p.lat.toFixed(5)},${p.lng.toFixed(5)}${p.address ? ` · ${p.address}` : ''}`)
    .join('\n');
  return {
    system: `당신은 ${t.destination.name} 현지 교통을 잘 아는 여행 가이드입니다. 실제 노선·역 이름만 쓰고, 모르면 지어내지 말고 대략적인 방법만 적습니다.`,
    user: `${t.destination.name} 여행 ${dayIndex + 1}일차(${fmtDate(addDays(t.startDate, dayIndex))}) 동선입니다. 기본 이동수단은 ${t.defaultMode}입니다.

${list}

각 장소에서 다음 장소로 가는 가장 합리적인 방법을 알려주세요.
- 1km 안쪽이면 보통 도보(WALK).
- 대중교통(TRANSIT)이면 노선 이름, 타는 역→내리는 역, 환승, 대략 요금을 한 줄로. 역까지 걷는 시간과 기다리는 시간도 min에 포함.
- text는 이모지로 시작하는 짧은 한국어 한 줄 (예: "🚇 미도스지선 난바→우메다 (4정거장, 240엔)", "🚶 도보 8분 (센니치마에 상점가 따라)").
JSON으로만:
{"moves":[{"from":1,"to":2,"mode":"WALK|TRANSIT|DRIVE|BICYCLE","min":숫자,"text":"..."}]}`,
  };
};

/**
 * movesPrompt 결과를 그 날 일정에 적용. 적용한 구간 수를 돌려준다.
 * asked: 물어볼 때의 장소 id 순서. 기다리는 사이 순서가 바뀐 구간은 엉뚱한 안내가 붙지 않게 건너뛴다
 */
export const applyMoves = (t: Trip, dayIndex: number, moves: AIMoveItem[], asked?: string[]) => {
  let n = 0;
  const places = t.days[dayIndex]?.places ?? [];
  for (const m of moves) {
    const at = Number(m.from) - 1;
    const k = asked ? places.findIndex((p) => p.id === asked[at]) : at;
    if (!(k >= 0 && k < places.length - 1) || typeof m.text !== 'string') continue;
    if (asked && places[k + 1].id !== asked[at + 1]) continue;
    if (setNote(t, dayIndex, k, m.text, m.mode as TravelMode, typeof m.min === 'number' ? m.min : undefined)) n++;
  }
  return n;
};
