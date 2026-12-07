import type { Leg, OpeningPeriod, Place, PlaceCategory, TravelMode } from '../types';
import { encodePolyline, simplify, type LatLng } from './geo';
import { freeLeg } from './osm';
import { uid } from './utils';
import { gActive, gAllow, gCapped } from './gquota';

/** google.maps 가 로드됐는지 */
export const mapsReady = () => typeof window !== 'undefined' && !!window.google?.maps?.importLibrary;

const placesLib = () => google.maps.importLibrary('places') as Promise<google.maps.PlacesLibrary>;

export const PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'photos',
  'regularOpeningHours',
  'websiteURI',
  'internationalPhoneNumber',
  'types',
  'primaryType',
  'googleMapsURI',
  'priceLevel',
  'editorialSummary',
];

const LIST_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'photos',
  'types',
  'primaryType',
  'googleMapsURI',
  'priceLevel',
  'regularOpeningHours',
];

export const categoryFromTypes = (types: string[] = [], primary?: string | null): PlaceCategory => {
  const all = [primary || '', ...types];
  const has = (...k: string[]) => all.some((t) => k.some((x) => t === x || t.endsWith('_' + x) || t.startsWith(x + '_')));
  if (has('lodging', 'hotel', 'hostel', 'motel', 'resort_hotel', 'guest_house', 'bed_and_breakfast')) return 'hotel';
  if (has('cafe', 'coffee_shop', 'bakery', 'tea_house', 'dessert_shop', 'ice_cream_shop', 'cafeteria')) return 'cafe';
  if (has('restaurant', 'food', 'bar', 'meal_takeaway', 'pub', 'izakaya', 'ramen', 'sushi', 'diner', 'food_court'))
    return 'food';
  if (has('airport', 'train_station', 'subway_station', 'bus_station', 'transit_station', 'ferry_terminal', 'light_rail_station'))
    return 'transport';
  if (has('shopping_mall', 'store', 'market', 'department_store', 'supermarket', 'outlet', 'convenience_store', 'gift_shop'))
    return 'shopping';
  if (has('amusement_park', 'aquarium', 'zoo', 'spa', 'water_park', 'bowling_alley', 'ski_resort', 'golf_course', 'stadium', 'casino', 'night_club'))
    return 'activity';
  if (has('tourist_attraction', 'museum', 'park', 'church', 'temple', 'shrine', 'historical', 'landmark', 'art_gallery', 'monument', 'castle', 'palace', 'national_park', 'beach', 'observation_deck', 'garden', 'place_of_worship', 'cultural'))
    return 'sight';
  return 'etc';
};

const PRICE: Record<string, number> = { FREE: 0, INEXPENSIVE: 1, MODERATE: 2, EXPENSIVE: 3, VERY_EXPENSIVE: 4 };

const DEFAULT_DURATION: Record<PlaceCategory, number> = {
  sight: 90,
  food: 70,
  cafe: 45,
  shopping: 90,
  hotel: 30,
  activity: 120,
  transport: 20,
  etc: 60,
};

export const defaultDurationFor = (c: PlaceCategory, fallback = 60) => DEFAULT_DURATION[c] ?? fallback;

/** google.maps.places.Place → 앱 Place */
export const fromGPlace = (g: google.maps.places.Place, extra?: Partial<Place>): Place => {
  const loc = g.location;
  const category = categoryFromTypes(g.types ?? [], g.primaryType);
  const periods: OpeningPeriod[] | undefined = g.regularOpeningHours?.periods?.map((p) => ({
    open: { day: p.open.day, hour: p.open.hour, minute: p.open.minute },
    close: p.close ? { day: p.close.day, hour: p.close.hour, minute: p.close.minute } : null,
  }));
  // 구글 사진은 볼 때마다 과금된다 → 함께 쓰는 키에서는 안 쓴다 (사진·리뷰는 '구글 지도에서 보기'로)
  let photoUrl: string | undefined;
  try {
    photoUrl = gActive() ? undefined : g.photos?.[0]?.getURI({ maxWidth: 480, maxHeight: 480 });
  } catch {
    photoUrl = undefined;
  }
  const priceLevel = g.priceLevel != null ? PRICE[String(g.priceLevel)] : undefined;
  return {
    id: uid(),
    placeId: g.id,
    name: g.displayName || '이름 없는 장소',
    address: g.formattedAddress || undefined,
    lat: loc?.lat() ?? 0,
    lng: loc?.lng() ?? 0,
    category,
    rating: g.rating ?? undefined,
    ratingCount: g.userRatingCount ?? undefined,
    priceLevel,
    photoUrl,
    mapsUrl: g.googleMapsURI || undefined,
    website: g.websiteURI || undefined,
    phone: g.internationalPhoneNumber || undefined,
    hours: g.regularOpeningHours?.weekdayDescriptions,
    periods,
    summary: g.editorialSummary || undefined,
    duration: DEFAULT_DURATION[category],
    ...extra,
  };
};

/* ---------------- 자동완성 ---------------- */

let sessionToken: google.maps.places.AutocompleteSessionToken | null = null;

export interface Suggestion {
  placeId: string;
  main: string;
  secondary: string;
  raw: google.maps.places.PlacePrediction;
}

export const autocomplete = async (input: string, bias?: LatLng | null, types?: string[]): Promise<Suggestion[]> => {
  if (!input.trim()) return [];
  const { AutocompleteSuggestion, AutocompleteSessionToken } = await placesLib();
  if (!sessionToken) sessionToken = new AutocompleteSessionToken();
  const req: google.maps.places.AutocompleteRequest = {
    input,
    sessionToken,
    language: 'ko',
  };
  if (bias) req.locationBias = { center: bias, radius: 50000 };
  if (types) req.includedPrimaryTypes = types;
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
  return suggestions
    .map((s) => s.placePrediction)
    .filter((p): p is google.maps.places.PlacePrediction => !!p)
    .map((p) => ({
      placeId: p.placeId,
      main: p.mainText?.text ?? p.text.text,
      secondary: p.secondaryText?.text ?? '',
      raw: p,
    }));
};

export const placeFromSuggestion = async (s: Suggestion): Promise<Place> => {
  const place = s.raw.toPlace();
  await place.fetchFields({ fields: PLACE_FIELDS });
  sessionToken = null; // 세션 종료
  return fromGPlace(place);
};

export const placeDetails = async (placeId: string): Promise<Place> => {
  const { Place: GPlace } = await placesLib();
  const place = new GPlace({ id: placeId, requestedLanguage: 'ko' });
  await place.fetchFields({ fields: PLACE_FIELDS });
  return fromGPlace(place);
};

/** 다른 언어로 된 장소 이름 (예: 타베로그 검색용 일본어 상호) */
export const placeNameIn = async (placeId: string, language: string): Promise<string | null> => {
  const { Place: GPlace } = await placesLib();
  const place = new GPlace({ id: placeId, requestedLanguage: language });
  await place.fetchFields({ fields: ['displayName'] });
  return place.displayName || null;
};

/* ---------------- 텍스트·주변 검색 ---------------- */

export const textSearch = async (query: string, bias?: LatLng | null, max = 5): Promise<Place[]> => {
  const { Place: GPlace } = await placesLib();
  const req: google.maps.places.SearchByTextRequest = {
    textQuery: query,
    fields: LIST_FIELDS,
    language: 'ko',
    maxResultCount: max,
  };
  if (bias) req.locationBias = { center: bias, radius: 30000 };
  const { places } = await GPlace.searchByText(req);
  return places.map((p) => fromGPlace(p));
};

export const nearbySearch = async (center: LatLng, types: string[], radius = 1200): Promise<Place[]> => {
  const { Place: GPlace, SearchNearbyRankPreference } = await placesLib();
  const { places } = await GPlace.searchNearby({
    fields: LIST_FIELDS,
    locationRestriction: { center, radius },
    includedPrimaryTypes: types,
    maxResultCount: 15,
    rankPreference: SearchNearbyRankPreference.POPULARITY,
    language: 'ko',
  });
  return places.map((p) => fromGPlace(p));
};

/* ---------------- 경로 ---------------- */

const G_MODE: Record<TravelMode, string> = {
  WALK: 'WALKING',
  TRANSIT: 'TRANSIT',
  DRIVE: 'DRIVING',
  BICYCLE: 'BICYCLING',
};

let routesBroken = false;
let directionsBroken = false;

/** Routes(신규) → Directions(레거시) → 무료 경로(OSRM)·직선추정 순으로 시도 */
export const computeLeg = async (a: LatLng, b: LatLng, mode: TravelMode): Promise<Leg> => {
  // 지도 한도에 닿아 무료 지도로 바뀌었으면 구글 경로도 쓰지 않는다
  const gOk = mapsReady() && !gCapped('map');
  if (gOk && !routesBroken && (await gAllow('routes'))) {
    try {
      const { Route } = (await google.maps.importLibrary('routes')) as google.maps.RoutesLibrary;
      if (Route?.computeRoutes) {
        const { routes } = await Route.computeRoutes({
          origin: a,
          destination: b,
          travelMode: G_MODE[mode] as google.maps.TravelModeString,
          fields: ['durationMillis', 'distanceMeters', 'path'],
          language: 'ko',
        });
        const r = routes?.[0];
        if (r && r.durationMillis != null) {
          const pts = (r.path ?? []).map((p) => ({ lat: p.lat, lng: p.lng }));
          return {
            durationSec: Math.round(r.durationMillis / 1000),
            distanceM: r.distanceMeters ?? 0,
            path: pts.length ? encodePolyline(simplify(pts)) : undefined,
            source: 'google',
            at: Date.now(),
          };
        }
        // 경로 없음 (예: 한국의 도보/자동차 경로) → 무료 경로로
        return freeLeg(a, b, mode);
      }
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      if (/not (been )?(enabled|authorized|activated)|PERMISSION_DENIED|ApiNotActivated|REQUEST_DENIED/i.test(msg)) {
        routesBroken = true;
      } else if (!/ZERO_RESULTS|NOT_FOUND|no route/i.test(msg)) {
        console.warn('Routes API 실패, 레거시로 재시도', e);
      }
    }
  }
  if (gOk && !directionsBroken && (await gAllow('directions'))) {
    try {
      const svc = new google.maps.DirectionsService();
      const res = await svc.route({
        origin: a,
        destination: b,
        travelMode: G_MODE[mode] as google.maps.TravelMode,
      });
      const route = res.routes[0];
      const leg = route?.legs[0];
      if (leg?.duration && leg.distance) {
        const pts = route.overview_path.map((p) => ({ lat: p.lat(), lng: p.lng() }));
        return {
          durationSec: leg.duration.value,
          distanceM: leg.distance.value,
          path: encodePolyline(simplify(pts)),
          source: 'google',
          at: Date.now(),
        };
      }
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      if (/REQUEST_DENIED|not (been )?(enabled|authorized|activated)/i.test(msg)) directionsBroken = true;
    }
  }
  return freeLeg(a, b, mode);
};

/** 목적지(도시)용: 국가 코드까지 */
export const destinationFromSuggestion = async (s: Suggestion) => {
  const place = s.raw.toPlace();
  await place.fetchFields({ fields: ['id', 'displayName', 'formattedAddress', 'location', 'addressComponents', 'photos'] });
  sessionToken = null;
  const country = place.addressComponents?.find((c) => c.types.includes('country'));
  let photoUrl: string | undefined;
  try {
    photoUrl = gActive() ? undefined : place.photos?.[0]?.getURI({ maxWidth: 1200, maxHeight: 800 });
  } catch {
    photoUrl = undefined;
  }
  return {
    name: place.displayName || s.main,
    address: place.formattedAddress || s.secondary,
    lat: place.location?.lat() ?? 0,
    lng: place.location?.lng() ?? 0,
    placeId: place.id,
    countryCode: country?.shortText || undefined,
    photoUrl,
  };
};
