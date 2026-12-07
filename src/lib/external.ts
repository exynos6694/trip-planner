/* 키 없이 쓰는 외부 API: 날씨(Open-Meteo), 도시 검색(Open-Meteo Geocoding), 환율(open.er-api) */
import { addDays, diffDays, today } from './utils';

export interface DayWeather {
  date: string;
  code: number;
  tmax: number;
  tmin: number;
  rain: number | null;
  kind: 'forecast' | 'lastyear';
}

const WMO: Record<number, [string, string]> = {
  0: ['☀️', '맑음'],
  1: ['🌤️', '대체로 맑음'],
  2: ['⛅', '구름 조금'],
  3: ['☁️', '흐림'],
  45: ['🌫️', '안개'],
  48: ['🌫️', '안개'],
  51: ['🌦️', '이슬비'],
  53: ['🌦️', '이슬비'],
  55: ['🌦️', '이슬비'],
  56: ['🌧️', '어는 비'],
  57: ['🌧️', '어는 비'],
  61: ['🌧️', '비'],
  63: ['🌧️', '비'],
  65: ['🌧️', '강한 비'],
  66: ['🌧️', '어는 비'],
  67: ['🌧️', '어는 비'],
  71: ['🌨️', '눈'],
  73: ['🌨️', '눈'],
  75: ['❄️', '많은 눈'],
  77: ['🌨️', '싸락눈'],
  80: ['🌦️', '소나기'],
  81: ['🌧️', '소나기'],
  82: ['⛈️', '강한 소나기'],
  85: ['🌨️', '눈 소나기'],
  86: ['🌨️', '눈 소나기'],
  95: ['⛈️', '뇌우'],
  96: ['⛈️', '뇌우·우박'],
  99: ['⛈️', '뇌우·우박'],
};

export const weatherInfo = (code: number) => WMO[code] ?? ['🌡️', '알 수 없음'];

const cache = new Map<string, Promise<DayWeather[]>>();

/** 16일 이내는 예보, 그 이후는 작년 같은 기간 실제 날씨 */
export const fetchWeather = (lat: number, lng: number, start: string, end: string): Promise<DayWeather[]> => {
  const k = `${lat.toFixed(2)},${lng.toFixed(2)},${start},${end}`;
  if (!cache.has(k)) cache.set(k, doFetchWeather(lat, lng, start, end).catch(() => []));
  return cache.get(k)!;
};

const doFetchWeather = async (lat: number, lng: number, start: string, end: string): Promise<DayWeather[]> => {
  const t = today();
  const maxForecast = addDays(t, 15);
  const out: DayWeather[] = [];
  const fStart = start < t ? t : start;
  const fEnd = end > maxForecast ? maxForecast : end;
  const daily = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max';
  if (fStart <= fEnd) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=${daily}&timezone=auto&start_date=${fStart}&end_date=${fEnd}`;
    const r = await fetch(url);
    if (r.ok) {
      const j = await r.json();
      j.daily?.time?.forEach((d: string, i: number) =>
        out.push({
          date: d,
          code: j.daily.weather_code[i],
          tmax: j.daily.temperature_2m_max[i],
          tmin: j.daily.temperature_2m_min[i],
          rain: j.daily.precipitation_probability_max?.[i] ?? null,
          kind: 'forecast',
        }),
      );
    }
  }
  // 예보 범위 밖 날짜 → 작년 같은 날
  const missing: string[] = [];
  for (let i = 0; i <= diffDays(start, end); i++) {
    const d = addDays(start, i);
    if (!out.find((w) => w.date === d)) missing.push(d);
  }
  if (missing.length && missing.length <= 40) {
    const shift = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
    let ls = shift(missing[0]);
    let le = shift(missing[missing.length - 1]);
    // 작년 날짜가 아직 아카이브에 없으면 2년 전
    if (le > addDays(t, -5)) {
      ls = shift(ls);
      le = shift(le);
    }
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&start_date=${ls}&end_date=${le}`;
    try {
      const r = await fetch(url);
      if (r.ok) {
        const j = await r.json();
        const yearsBack = Number(missing[0].slice(0, 4)) - Number(ls.slice(0, 4));
        j.daily?.time?.forEach((d: string, i: number) => {
          const target = `${Number(d.slice(0, 4)) + yearsBack}${d.slice(4)}`;
          if (!missing.includes(target)) return;
          out.push({
            date: target,
            code: j.daily.weather_code[i],
            tmax: j.daily.temperature_2m_max[i],
            tmin: j.daily.temperature_2m_min[i],
            rain: null,
            kind: 'lastyear',
          });
        });
      }
    } catch {
      /* 무시 */
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
};

export interface CityResult {
  name: string;
  detail: string;
  lat: number;
  lng: number;
  countryCode?: string;
}

// 무료 지오코더는 한글 지명을 잘 못 찾으므로 인기 여행지는 영문으로 바꿔서 검색
const KO_ALIASES: Record<string, string> = {
  도쿄: 'Tokyo', 오사카: 'Osaka', 교토: 'Kyoto', 후쿠오카: 'Fukuoka', 삿포로: 'Sapporo', 오키나와: 'Naha', 나하: 'Naha',
  나고야: 'Nagoya', 요코하마: 'Yokohama', 고베: 'Kobe', 나라: 'Nara', 히로시마: 'Hiroshima', 가나자와: 'Kanazawa',
  하코네: 'Hakone', 마쓰야마: 'Matsuyama', 가고시마: 'Kagoshima', 구마모토: 'Kumamoto', 벳푸: 'Beppu', 유후인: 'Yufu',
  오타루: 'Otaru', 하코다테: 'Hakodate', 시즈오카: 'Shizuoka', 다카마쓰: 'Takamatsu', 센다이: 'Sendai', 닛코: 'Nikko',
  방콕: 'Bangkok', 치앙마이: 'Chiang Mai', 푸켓: 'Phuket', 파타야: 'Pattaya', 다낭: 'Da Nang', 하노이: 'Hanoi',
  호치민: 'Ho Chi Minh City', 나트랑: 'Nha Trang', 냐짱: 'Nha Trang', 푸꾸옥: 'Phu Quoc', 호이안: 'Hoi An', 달랏: 'Da Lat',
  세부: 'Cebu City', 보라카이: 'Boracay', 마닐라: 'Manila', 보홀: 'Tagbilaran', 발리: 'Denpasar', 자카르타: 'Jakarta',
  싱가포르: 'Singapore', 쿠알라룸푸르: 'Kuala Lumpur', 코타키나발루: 'Kota Kinabalu', 페낭: 'George Town',
  타이베이: 'Taipei', 가오슝: 'Kaohsiung', 타이중: 'Taichung', 홍콩: 'Hong Kong', 마카오: 'Macau', 상하이: 'Shanghai',
  베이징: 'Beijing', 칭다오: 'Qingdao', 장가계: 'Zhangjiajie', 시안: "Xi'an", 청두: 'Chengdu', 울란바토르: 'Ulaanbaatar',
  블라디보스토크: 'Vladivostok', 괌: 'Hagatna', 사이판: 'Saipan', 하와이: 'Honolulu', 호놀룰루: 'Honolulu',
  파리: 'Paris', 런던: 'London', 로마: 'Rome', 밀라노: 'Milan', 피렌체: 'Florence', 베네치아: 'Venice', 나폴리: 'Naples',
  바르셀로나: 'Barcelona', 마드리드: 'Madrid', 세비야: 'Seville', 리스본: 'Lisbon', 포르투: 'Porto', 프라하: 'Prague',
  빈: 'Vienna', 비엔나: 'Vienna', 잘츠부르크: 'Salzburg', 부다페스트: 'Budapest', 뮌헨: 'Munich', 베를린: 'Berlin',
  프랑크푸르트: 'Frankfurt', 취리히: 'Zurich', 인터라켄: 'Interlaken', 암스테르담: 'Amsterdam', 브뤼셀: 'Brussels',
  이스탄불: 'Istanbul', 아테네: 'Athens', 산토리니: 'Thira', 두브로브니크: 'Dubrovnik', 니스: 'Nice', 에든버러: 'Edinburgh',
  코펜하겐: 'Copenhagen', 스톡홀름: 'Stockholm', 헬싱키: 'Helsinki', 오슬로: 'Oslo', 레이캬비크: 'Reykjavik',
  뉴욕: 'New York', 로스앤젤레스: 'Los Angeles', 엘에이: 'Los Angeles', 샌프란시스코: 'San Francisco', 라스베이거스: 'Las Vegas',
  시애틀: 'Seattle', 시카고: 'Chicago', 보스턴: 'Boston', 워싱턴: 'Washington', 마이애미: 'Miami', 올랜도: 'Orlando',
  밴쿠버: 'Vancouver', 토론토: 'Toronto', 칸쿤: 'Cancun', 멕시코시티: 'Mexico City', 시드니: 'Sydney', 멜버른: 'Melbourne',
  브리즈번: 'Brisbane', 골드코스트: 'Gold Coast', 케언즈: 'Cairns', 오클랜드: 'Auckland', 퀸스타운: 'Queenstown',
  두바이: 'Dubai', 아부다비: 'Abu Dhabi', 몰디브: 'Male', 카이로: 'Cairo',
  서울: 'Seoul', 부산: 'Busan', 제주: 'Jeju City', 제주도: 'Jeju City', 서귀포: 'Seogwipo', 강릉: 'Gangneung', 속초: 'Sokcho',
  여수: 'Yeosu', 경주: 'Gyeongju', 전주: 'Jeonju', 통영: 'Tongyeong', 대구: 'Daegu', 인천: 'Incheon', 대전: 'Daejeon', 광주: 'Gwangju',
};

const hasHangul = (s: string) => /[가-힣]/.test(s);

/** 구글 키가 없을 때 쓰는 도시 검색 (Open-Meteo + Photon) */
export const searchCity = async (q: string): Promise<CityResult[]> => {
  const query = q.trim();
  if (!query) return [];
  const terms = new Set<string>();
  if (KO_ALIASES[query]) terms.add(KO_ALIASES[query]);
  Object.entries(KO_ALIASES)
    .filter(([k]) => k !== query && k.startsWith(query))
    .slice(0, 2)
    .forEach(([, v]) => terms.add(v));
  if (!hasHangul(query) || !terms.size) terms.add(query);

  const meteo = async (name: string): Promise<CityResult[]> => {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=ko&format=json`);
    if (!r.ok) return [];
    const j = await r.json();
    return (j.results || []).map(
      (x: { name: string; admin1?: string; country?: string; latitude: number; longitude: number; country_code?: string }) => ({
        name: x.name,
        detail: [x.admin1, x.country].filter(Boolean).join(', '),
        lat: x.latitude,
        lng: x.longitude,
        countryCode: x.country_code,
      }),
    );
  };

  const photon = async (name: string): Promise<CityResult[]> => {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(name)}&limit=6&osm_tag=place`);
    if (!r.ok) return [];
    const j = await r.json();
    return (j.features || []).map(
      (f: { geometry: { coordinates: [number, number] }; properties: { name: string; state?: string; country?: string; countrycode?: string } }) => ({
        name: f.properties.name,
        detail: [f.properties.state, f.properties.country].filter(Boolean).join(', '),
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0],
        countryCode: f.properties.countrycode,
      }),
    );
  };

  const lists = await Promise.all([...terms].map((t) => meteo(t).catch(() => [] as CityResult[])));
  let out = lists.flat();
  if (out.length < 2 && hasHangul(query)) out = [...out, ...(await photon(query).catch(() => [] as CityResult[]))];
  const seen = new Set<string>();
  return out
    .filter((c) => {
      const k = `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 7);
};

const rateCache = new Map<string, Promise<number | null>>();

/** 1 from = ? to */
export const fetchRate = (from: string, to: string): Promise<number | null> => {
  if (from === to) return Promise.resolve(1);
  const k = `${from}>${to}`;
  if (!rateCache.has(k)) {
    rateCache.set(
      k,
      (async () => {
        try {
          const r = await fetch(`https://open.er-api.com/v6/latest/${from}`);
          if (r.ok) {
            const j = await r.json();
            const v = j?.rates?.[to];
            if (typeof v === 'number') return v;
          }
        } catch {
          /* 다음 후보 */
        }
        try {
          const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`);
          if (r.ok) {
            const j = await r.json();
            const v = j?.rates?.[to];
            if (typeof v === 'number') return v;
          }
        } catch {
          /* 실패 */
        }
        rateCache.delete(k);
        return null;
      })(),
    );
  }
  return rateCache.get(k)!;
};
