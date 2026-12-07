import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { Place, Trip } from '../types';
import { useApp } from '../store';
import { findPlace } from '../lib/trip';
import { japaneseName, quickLocalName, tabelogUrl } from '../lib/tabelog';

export const STYLE = {
  // 일정 편집 칸의 버튼들과 같은 모양
  button: 'btn-outline py-1.5 text-xs',
  // 장소 카드의 작은 알약 모양
  chip: 'mr-1 flex items-center gap-1 rounded-full border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-500 hover:text-slate-900 dark:border-slate-600 dark:text-slate-300 dark:hover:text-slate-100',
};

/**
 * 타베로그 검색 버튼. 일본어 상호로 찾아야 잘 맞아서, 버튼이 보이면 미리 일본어 상호를 찾아 두고
 * 일정에 있는 장소면 저장해 다른 사람도 다시 찾지 않게 한다.
 */
export default function TabelogButton({ trip, place, variant }: { trip: Trip; place: Place; variant: keyof typeof STYLE }) {
  const settings = useApp((s) => s.settings);
  const quick = quickLocalName(place);
  const [found, setFound] = useState<string | null>(null);
  const ja = quick || found;

  const save = (name: string) => {
    if (place.localName === name) return;
    const t = useApp.getState().trips.find((x) => x.id === trip.id);
    if (!t || !findPlace(t, place.id)) return; // 미리보기 장소는 저장하지 않는다
    useApp.getState().updateTrip(
      trip.id,
      (x) => {
        const f = findPlace(x, place.id);
        if (f) f.place.localName = name;
      },
      { undoable: false },
    );
  };

  useEffect(() => {
    if (quick) return;
    let alive = true;
    void japaneseName(place, settings).then((n) => {
      if (!alive || !n) return;
      setFound(n);
      save(n);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.id, quick]);

  return (
    <a
      className={STYLE[variant]}
      href={tabelogUrl(ja || place.name)}
      target="_blank"
      rel="noreferrer"
      title={ja ? `타베로그에서 '${ja}' 검색` : '타베로그에서 별점·리뷰 보기'}
      onClick={async (e) => {
        if (ja) return; // 일본어 상호를 이미 알면 바로 열린다
        // 아직 찾는 중: 창을 먼저 열어 두고(팝업 차단 방지) 찾은 뒤 이동
        e.preventDefault();
        const w = window.open('', '_blank');
        w?.document.write('<p style="font:15px -apple-system,sans-serif;padding:24px;color:#555">타베로그 여는 중…</p>');
        const n = await japaneseName(place, settings);
        if (n) save(n);
        const url = tabelogUrl(n || place.name);
        if (w) {
          w.opener = null;
          w.location.href = url;
        } else location.href = url;
      }}
    >
      {variant === 'button' && <ExternalLink size={14} />}
      타베로그
      {variant === 'chip' && <ExternalLink size={11} />}
    </a>
  );
}
