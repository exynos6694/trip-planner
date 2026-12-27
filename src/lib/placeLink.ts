/**
 * 붙여 넣은 구글 지도 링크 → 장소.
 * 이름·위치·장소 번호는 링크에서 읽고, 분류·영업시간 같은 나머지는 지금 쓰는 지도(구글 무료 한도 안 또는 무료 지도)에서 채운다.
 */
import type { Place, PlaceCategory } from '../types';
import { useUI, toast } from '../store';
import { findMapsLinks, isShortLink, parseMapsUrl, sameName, type FoundLink, type GmapsLink } from './gmapsLink';
import { haversine, type LatLng } from './geo';
import { gAllow } from './gquota';
import { defaultDurationFor, placeDetails } from './google';
import { hasHangul, nominatimSearch, photonSearch, reverseName } from './osm';
import { googleOn, searchPlaces } from './places';
import { expandMapsLink } from './sync';
import { makePlace } from './trip';
import { fmtDistance } from './utils';

const NOT_PLACE = {
  dir: '길찾기 링크예요. 구글 지도에서 장소 하나를 연 다음 공유한 링크를 넣어 주세요.',
  list: '저장한 목록 링크예요. 목록에서 장소를 하나씩 연 다음 공유한 링크를 넣어 주세요.',
  view: '장소가 들어 있지 않은 지도 링크예요. 장소를 누른 다음 공유한 링크를 넣어 주세요.',
};

const CATEGORY_WORDS: [PlaceCategory, RegExp][] = [
  ['hotel', /호텔|호스텔|료칸|게스트하우스|에어비앤비|ホテル|旅館|ゲストハウス|hotel|hostel|\binn\b|ryokan|guest ?house|airbnb/i],
  ['transport', /역$|역 |공항|터미널|정류장|駅|空港|ターミナル|station|airport|terminal/i],
  ['cafe', /카페|커피|베이커리|디저트|제과|스타벅스|カフェ|珈琲|コーヒー|喫茶|ベーカリー|パン|cafe|café|coffee|bakery|patisserie|starbucks/i],
  [
    'food',
    /식당|맛집|라멘|스시|초밥|우동|소바|야키|타코|돈카츠|규카츠|카레|이자카야|레스토랑|술집|바$|ラーメン|らーめん|寿司|鮨|すし|うどん|そば|焼|たこ|とんかつ|カツ|カレー|居酒屋|食堂|酒場|串|ramen|sushi|udon|soba|izakaya|restaurant|yakiniku|grill|bistro|kitchen|diner|curry/i,
  ],
  ['activity', /유니버설|테마파크|놀이공원|수족관|동물원|온천|스파|水族館|動物園|温泉|銭湯|universal|theme park|aquarium|\bzoo\b|onsen|\bspa\b/i],
  ['shopping', /백화점|쇼핑|시장|상점가|아울렛|마트|돈키호테|드럭|百貨店|市場|商店街|アウトレット|ドン・キホーテ|mall|market|outlet|department|don quijote|shop|store/i],
  ['sight', /성$|성 |신사|사원|공원|박물관|미술관|전망대|타워|궁|城|神社|大社|寺|公園|博物館|美術館|展望|タワー|castle|shrine|temple|park|museum|tower|palace|observatory|gallery/i],
];
/** 무료 지도에서 못 찾은 장소의 분류를 이름으로 짐작한다 (아이콘과 기본 머무는 시간에 쓴다) */
export const guessCategory = (name: string): PlaceCategory => CATEGORY_WORDS.find(([, re]) => re.test(name))?.[0] ?? 'etc';

const lookFor = async (q: string, at: LatLng, within: number) =>
  (hasHangul(q) ? await nominatimSearch(q, at, 5) : await photonSearch(q, at, 5))
    .map((p) => ({ p, d: haversine(p, at) }))
    .filter(({ d }) => d < within)
    .sort((a, b) => a.d - b.d);

/**
 * 무료 지도에서 같은 장소를 찾는다.
 * 링크의 위치가 대략일 때는 3km까지 보되, 멀리 있는 것은 하나뿐인 명소처럼 다른 지점과 헷갈릴 일이 없을 때만 쓴다.
 */
const freeMatch = async (name: string, at: LatLng, rough: boolean): Promise<Place | null> => {
  const list = await lookFor(name, at, rough ? 3000 : 250).catch(() => []);
  const near = list.find(({ p, d }) => d < 250 || (d < 600 && sameName(p.name, name)));
  if (near) return near.p;
  return list.length === 1 && !['food', 'cafe', 'shopping', 'etc'].includes(list[0].p.category) ? list[0].p : null;
};

/** 분류를 이름으로 알 수 없는 가게: '이치란 도톤보리점'의 '이치란'만으로 바로 옆에서 찾아 분류만 빌려 쓴다 */
const kindNearby = async (name: string, at: LatLng): Promise<PlaceCategory> => {
  const head = name.split(/\s+/)[0];
  if (head === name || head.length < (/^[\x20-\x7e]+$/.test(head) ? 4 : 2)) return 'etc';
  const [hit] = await lookFor(head, at, 250).catch(() => []);
  return hit?.p.category ?? 'etc';
};

/** 위치를 아는 장소: 이름과 위치는 링크 것을 쓰고 나머지를 채운다 */
const build = async (l: GmapsLink & { pos: LatLng }): Promise<{ place: Place; rough: boolean }> => {
  const hit = l.name ? await freeMatch(l.name, l.pos, !!l.rough) : null;
  const info = !l.name || (!hit && !l.address) ? await reverseName(l.pos) : null;
  const name = l.name ?? info?.name ?? '지도에서 고른 위치';
  let category = hit && hit.category !== 'etc' ? hit.category : guessCategory(name);
  if (category === 'etc' && l.name) category = await kindNearby(l.name, l.pos);
  const { lat, lng } = l.rough && hit ? hit : l.pos;
  const place = makePlace(
    {
      ...hit,
      name,
      address: l.address ?? hit?.address ?? info?.address,
      lat,
      lng,
      category,
      placeId: l.placeId,
      mapsUrl: l.mapsUrl,
      // 현지 이름은 타베로그 검색에 쓰인다
      summary: hit && !sameName(hit.name, name) ? hit.name : hit?.summary,
    },
    defaultDurationFor(category),
  );
  return { place, rough: !!l.rough && !hit };
};

interface Found {
  places: Place[];
  /** 이름으로 찾아 후보가 여럿일 때의 검색어 */
  query?: string;
  /** 위치가 대략인지 */
  rough?: boolean;
}

const resolveLink = async (f: FoundLink, near: LatLng, nearName?: string): Promise<Found> => {
  let link: GmapsLink | null = null;
  let problem = '구글 지도의 장소 링크가 아니에요.';
  try {
    link = parseMapsUrl(isShortLink(f.url) ? await expandMapsLink(f.url) : f.url, f.hint);
  } catch (e) {
    problem = (e as Error).message;
  }
  if (link && link.kind !== 'place') throw new Error(NOT_PLACE[link.kind]);
  // 링크를 못 열었어도 함께 온 이름이 있으면 그 이름으로 찾아본다
  link ??= f.hint ? { kind: 'place', name: f.hint } : null;
  if (!link) throw new Error(problem);

  if (link.placeId && googleOn() && (await gAllow('details'))) {
    try {
      return { places: [await placeDetails(link.placeId)] };
    } catch (e) {
      console.warn('구글 장소 상세 실패', e);
    }
  }
  // 위치를 알면 바로 장소로. 검색 화면을 공유한 링크처럼 이름과 보던 곳만 있으면 그 둘레에서 찾는다
  if (link.pos && (!link.rough || link.placeId)) {
    const { place, rough } = await build({ ...link, pos: link.pos });
    return { places: [place], rough };
  }
  if (!link.name) throw new Error('이 링크에는 장소 이름이 없어요. 장소 이름으로 검색해 주세요.');
  const { places } = await searchPlaces(link.name, link.pos ?? near, 10, nearName);
  if (!places.length) throw new Error(`지도에서 '${link.name}' 장소를 찾지 못했어요. 현지어나 영어 이름으로 검색해 주세요.`);
  if (places.length === 1) return { places: [{ ...places[0], placeId: places[0].placeId ?? link.placeId, mapsUrl: places[0].mapsUrl ?? link.mapsUrl }] };
  return { places, query: link.name };
};

/** 여행지에서 이보다 멀면 다른 곳 링크를 넣은 게 아닌지 알려 준다 */
const FAR = 300e3;

/**
 * 글에 들어 있는 구글 지도 링크를 모두 풀어 지도에 띄운다: 하나면 장소 카드로, 여러 개면 아래쪽 목록으로.
 * 실패하면 이유를 적은 오류를 던진다.
 */
export const showLinks = async (text: string, near: LatLng, nearName?: string, stale?: () => boolean) => {
  const links = findMapsLinks(text);
  const done: Found[] = [];
  const failed: string[] = [];
  for (const f of links) {
    try {
      done.push(await resolveLink(f, near, nearName));
    } catch (e) {
      failed.push((e as Error).message);
    }
    if (stale?.()) return; // 그사이 다른 것을 찾기 시작했다
  }
  if (!done.length) throw new Error(failed[0] ?? '구글 지도 링크를 찾지 못했어요.');

  const ui = useUI.getState();
  // 링크 여러 개 중 하나가 이름으로 찾은 후보 여럿이면 맨 앞 것만 쓴다
  const places = done.length === 1 ? done[0].places : done.map((d) => d.places[0]);
  const [first] = places;
  if (places.length === 1) ui.set({ preview: first, selectedPlaceId: null, nearby: [] });
  else ui.set({ nearby: places, nearbyLabel: done[0].query ? `'${done[0].query}' 검색 결과` : '링크로 가져온 곳', preview: null, selectedPlaceId: null });
  ui.focusOn(first.lat, first.lng, 16);

  const far = haversine(first, near);
  if (failed.length) toast(`링크 ${links.length}개 중 ${failed.length}개는 열지 못했어요: ${failed[0]}`, 'error');
  else if (far > FAR) toast(`${nearName ?? '여행지'}에서 ${fmtDistance(far)} 떨어진 곳이에요. 맞는 링크인지 확인해 주세요.`);
  else if (done.some((d) => d.rough)) toast('링크에 정확한 위치가 없어 핀이 조금 어긋날 수 있어요. 구글 지도에서는 정확한 곳이 열려요.');
};
