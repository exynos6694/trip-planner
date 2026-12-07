import { ExternalLink } from 'lucide-react';
import type { Place, Trip } from '../types';
import { isJapan } from '../lib/utils';
import { STYLE } from './TabelogButton';

const HANGUL = /[\uac00-\ud7a3]/;

/** 네이버 블로그 검색어: 한글 이름이면 그대로, 아니면 지역을 붙여 한국어 후기가 걸리게 */
export const naverBlogUrl = (trip: Trip, place: Place) => {
  const region = isJapan(trip.destination.countryCode, place.address) ? '일본' : trip.destination.name.split(/[,·\s]/)[0];
  const q = HANGUL.test(place.name) ? place.name : `${region} ${place.name}`.trim();
  return `https://search.naver.com/search.naver?ssc=tab.blog.all&query=${encodeURIComponent(q)}`;
};

/** 한국 여행자 후기(네이버 블로그) 바로 보기 */
export default function NaverBlogButton({ trip, place, variant }: { trip: Trip; place: Place; variant: keyof typeof STYLE }) {
  return (
    <a className={STYLE[variant]} href={naverBlogUrl(trip, place)} target="_blank" rel="noreferrer" title="네이버 블로그에서 후기 보기">
      {variant === 'button' && <ExternalLink size={14} />}
      블로그 후기
      {variant === 'chip' && <ExternalLink size={11} />}
    </a>
  );
}
