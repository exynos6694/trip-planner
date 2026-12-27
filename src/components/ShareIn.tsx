import { useEffect } from 'react';
import { toast, useApp, useUI } from '../store';
import { nav, useHash } from '../hooks/useHash';
import { findMapsLinks } from '../lib/gmapsLink';
import { useSync } from '../lib/sync';
import { dDay, fmtRange } from '../lib/utils';
import { Modal } from './ui';

/** 다른 앱에서 '공유'로 보낸 구글 지도 링크를 어느 여행에 넣을지 정한다. 링크는 여행 화면이 열리면서 푼다 */
export default function ShareIn() {
  const text = useUI((s) => s.incoming);
  const set = useUI((s) => s.set);
  const trips = useApp((s) => s.trips);
  const ready = useSync((s) => s.mode === 'local' || s.joined);
  const inTrip = useHash().startsWith('trip/');

  const waiting = !!text && ready && !inTrip;
  const usable = !!text && findMapsLinks(text, 1).length > 0;
  const list = [...trips].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const coming = list.filter((t) => dDay(t.startDate, t.endDate).state !== 'past');
  const only = coming.length === 1 ? coming[0].id : list.length === 1 ? list[0].id : null;
  const problem = !usable ? '공유한 내용에 구글 지도 링크가 없어요' : !list.length ? '여행을 먼저 만든 뒤 다시 공유해 주세요' : '';

  useEffect(() => {
    if (!waiting) return;
    if (problem) {
      set({ incoming: null });
      toast(problem, 'error');
    } else if (only) nav(`/trip/${only}`);
  }, [waiting, problem, only, set]);

  if (!waiting || problem || only) return null;
  return (
    <Modal open onClose={() => set({ incoming: null })} title="어느 여행에 넣을까요?">
      <div className="space-y-2">
        {[...coming, ...list.filter((t) => !coming.includes(t))].map((t) => (
          <button key={t.id} className="card w-full px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => nav(`/trip/${t.id}`)}>
            <b className="block font-semibold">
              {t.emoji} {t.title}
            </b>
            <span className="text-xs text-slate-500">{fmtRange(t.startDate, t.endDate)}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
