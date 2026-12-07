/**
 * 타베로그 연결. 공식 API가 없어 별점을 가져오지 않고 검색 결과를 연다.
 * 타베로그의 한국어 표기는 '킨류우', '호우라이', '혼텐'처럼 우리가 쓰는 이름과 달라서
 * 일본어 상호로 찾아야 잘 맞는다 → 장소마다 일본어 상호를 한 번 찾아서 저장해 둔다.
 */
import type { Place, Settings } from '../types';
import { osmLocalName } from './osm';
import { placeNameIn } from './google';
import { googleOn } from './places';
import { gAllow } from './gquota';
import { aiConfigured, extractJSON, runAI } from './ai';

const JA = /[぀-ヿ㐀-鿿]/;
const KO = /[가-힣]/;
const usable = (n?: string | null): n is string => !!n && !KO.test(n) && n.trim().length > 0 && n.length <= 40;

export const tabelogUrl = (query: string) => `https://tabelog.com/kr/rstLst/?sw=${encodeURIComponent(query.trim())}`;

/** 이미 가진 정보로 바로 알 수 있는 현지 이름 (없으면 null) */
export const quickLocalName = (p: Place): string | null => {
  if (usable(p.localName)) return p.localName;
  if (usable(p.name)) return p.name; // 이름이 이미 일본어·영문
  // 무료 지도·AI로 찾은 장소: summary에 "현지 이름 · 영어 이름"
  const first = p.summary?.split(' · ')[0]?.trim();
  if (usable(first) && JA.test(first)) return first;
  return null;
};

const cache = new Map<string, Promise<string | null>>();

/** 타베로그 검색용 일본어 상호: OpenStreetMap → 구글(일본어) → AI 순으로 찾는다 */
export const japaneseName = (p: Place, settings: Settings): Promise<string | null> => {
  const quick = quickLocalName(p);
  if (quick) return Promise.resolve(quick);
  const key = p.placeId || p.osmId || `${p.name}|${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  let job = cache.get(key);
  if (!job) {
    job = find(p, settings).catch(() => null);
    cache.set(key, job);
  }
  return job;
};

const find = async (p: Place, settings: Settings): Promise<string | null> => {
  if (p.osmId) {
    const n = await osmLocalName(p.osmId).catch(() => null);
    if (usable(n)) return n;
  }
  if (p.placeId && googleOn() && (await gAllow('details'))) {
    const n = await placeNameIn(p.placeId, 'ja').catch(() => null);
    if (usable(n)) return n;
  }
  if (aiConfigured(settings)) {
    const text = await runAI(settings, {
      system: '일본 음식점·카페 이름을 타베로그(食べログ)에 등록된 일본어 상호로 바꿉니다. 모르는 가게를 지어내지 않습니다.',
      messages: [
        {
          role: 'user',
          content: `가게: "${p.name}"${p.address ? `\n주소: ${p.address}` : ''}\n타베로그에서 이 가게를 찾을 때 쓸 일본어 상호를 알려 주세요. 지점이 확실하면 지점명까지(예: 一蘭 道頓堀店本館), 아니면 가게 이름만.\nJSON으로만: {"ja":"..."}`,
        },
      ],
      json: true,
    });
    const n = extractJSON<{ ja?: string }>(text).ja?.trim();
    if (usable(n)) return n;
  }
  return null;
};
