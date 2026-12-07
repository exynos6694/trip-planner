/**
 * 장소 검색·주변 검색 창구. 구글 지도가 켜져 있으면 구글, 아니면 무료(OpenStreetMap) 서비스를 쓴다.
 */
import type { Place } from '../types';
import { useApp, useMaps } from '../store';
import { autocomplete, mapsReady, nearbySearch, placeFromSuggestion, textSearch } from './google';
import { hasHangul, nominatimSearch, photonNearby, photonSearch, photonSuggest } from './osm';
import { aiConfigured, extractJSON, runAI } from './ai';
import { haversine, type LatLng } from './geo';
import { gAllow, gCapped } from './gquota';

/** 구글 지도 API가 실제로 쓸 수 있는 상태인지 */
export const googleOn = () => useMaps.getState().status === 'ready' && mapsReady();

export interface Suggestion {
  key: string;
  main: string;
  secondary: string;
  pick: () => Promise<Place>;
}

/** 입력하는 동안 보여줄 후보. 무료 모드에서 한글 입력은 엔터 검색으로 처리 */
export const suggestPlaces = async (q: string, bias?: LatLng | null): Promise<Suggestion[]> => {
  if (!q.trim()) return [];
  // 자동완성은 고른 뒤 장소 상세까지 불러야 쓸모가 있으니 둘 다 한도 안일 때만 구글
  if (googleOn() && !gCapped('details') && (await gAllow('autocomplete'))) {
    const list = await autocomplete(q, bias);
    return list.map((s) => ({
      key: s.placeId,
      main: s.main,
      secondary: s.secondary,
      pick: async () => {
        if (await gAllow('details')) return placeFromSuggestion(s);
        const found = (await freeSearch(s.main, bias, 1)).places[0];
        if (!found) throw new Error('장소를 찾지 못했어요');
        return found;
      },
    }));
  }
  if (hasHangul(q)) return [];
  const list = await photonSuggest(q, bias);
  return list.map((s) => ({ key: s.key, main: s.main, secondary: s.secondary, pick: async () => s.place }));
};

const translateCache = new Map<string, string[]>();

/** 한국어 검색어 → 현지어·영어 검색어 (AI) */
const aiLocalQueries = async (q: string, near?: string): Promise<string[]> => {
  const settings = useApp.getState().settings;
  if (!aiConfigured(settings)) return [];
  const key = `${q}|${near}`;
  if (translateCache.has(key)) return translateCache.get(key)!;
  const text = await runAI(settings, {
    system: '당신은 지도 검색을 돕는 도우미입니다. 한국어 장소 검색어를 현지 지도(OpenStreetMap)에서 찾을 수 있는 이름으로 바꿉니다.',
    messages: [
      {
        role: 'user',
        content: `검색어: "${q}"${near ? `\n지역: ${near}` : ''}\n이 장소(또는 체인점·음식 종류)를 현지 지도에서 찾을 때 쓸 검색어를 현지어 표기와 영어 표기로 최대 3개 주세요. 지역명은 넣지 마세요.\nJSON으로만: {"queries":["..."]}`,
      },
    ],
    json: true,
  });
  const out = (extractJSON<{ queries?: string[] }>(text).queries || []).filter((x) => typeof x === 'string' && x.trim()).slice(0, 3);
  translateCache.set(key, out);
  return out;
};

export interface SearchResult {
  places: Place[];
  /** AI가 바꿔 준 검색어 (있으면 안내용) */
  via?: string;
}

/** 엔터로 하는 전체 검색 */
export const searchPlaces = async (q: string, bias?: LatLng | null, max = 15, nearName?: string): Promise<SearchResult> => {
  if (googleOn() && (await gAllow('text'))) return { places: await textSearch(q, bias, max) };
  return freeSearch(q, bias, max, nearName);
};

/** 무료 검색 (OpenStreetMap). 못 찾으면 AI가 현지어 검색어로 바꿔 다시 찾는다 */
const freeSearch = async (q: string, bias?: LatLng | null, max = 15, nearName?: string): Promise<SearchResult> => {
  const close = (list: Place[]) => (bias ? list.filter((p) => haversine(p, bias) < 80000) : list);
  if (!hasHangul(q)) {
    const res = close(await photonSearch(q, bias, max));
    if (res.length) return { places: res };
  } else {
    const res = close(await nominatimSearch(q, bias, max));
    if (res.length) return { places: res };
  }
  // 못 찾으면 AI에게 현지어 검색어를 받아 다시 찾는다
  for (const alt of await aiLocalQueries(q, nearName)) {
    const res = close(await photonSearch(alt, bias, max));
    if (res.length) return { places: res, via: alt };
  }
  return { places: [] };
};

export interface NearbyPreset {
  label: string;
  emoji: string;
  /** 구글 Places 유형 */
  types: string[];
  /** OpenStreetMap 태그 (key:value) */
  osm: string[];
}

export const NEARBY_PRESETS: NearbyPreset[] = [
  { label: '맛집', emoji: '🍽️', types: ['restaurant'], osm: ['amenity:restaurant', 'amenity:fast_food', 'amenity:food_court'] },
  { label: '카페', emoji: '☕', types: ['cafe', 'coffee_shop', 'bakery'], osm: ['amenity:cafe', 'shop:bakery', 'shop:confectionery'] },
  {
    label: '관광지',
    emoji: '🏛️',
    types: ['tourist_attraction', 'museum', 'park'],
    osm: ['tourism:attraction', 'tourism:museum', 'tourism:viewpoint', 'tourism:gallery', 'historic:castle', 'amenity:place_of_worship'],
  },
  { label: '쇼핑', emoji: '🛍️', types: ['shopping_mall', 'department_store', 'market'], osm: ['shop:mall', 'shop:department_store', 'amenity:marketplace'] },
  { label: '술집', emoji: '🍺', types: ['bar', 'pub'], osm: ['amenity:bar', 'amenity:pub', 'amenity:biergarten'] },
  { label: '편의점', emoji: '🏪', types: ['convenience_store'], osm: ['shop:convenience'] },
  { label: '약국', emoji: '💊', types: ['pharmacy', 'drugstore'], osm: ['amenity:pharmacy', 'shop:chemist'] },
  { label: '숙소', emoji: '🏨', types: ['lodging'], osm: ['tourism:hotel', 'tourism:hostel', 'tourism:guest_house', 'tourism:apartment'] },
  { label: '지하철', emoji: '🚇', types: ['subway_station', 'train_station'], osm: ['railway:station', 'railway:halt', 'station:subway'] },
  { label: '환전·ATM', emoji: '💱', types: ['atm', 'bank'], osm: ['amenity:atm', 'amenity:bank', 'amenity:bureau_de_change'] },
];

export const nearbyPlaces = async (center: LatLng, preset: NearbyPreset): Promise<Place[]> => {
  if (googleOn() && (await gAllow('nearby'))) return nearbySearch(center, preset.types);
  return photonNearby(center, preset.osm, 1, 20);
};
