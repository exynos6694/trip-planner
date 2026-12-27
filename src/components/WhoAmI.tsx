import { useState } from 'react';
import type { Trip } from '../types';
import { toast, useApp } from '../store';
import { getMe } from '../lib/me';
import { renamePeople } from '../lib/people';
import { useSync } from '../lib/sync';
import { josa } from '../lib/utils';

const skipKey = (tripId: string) => `trip-planner-not-traveler:${tripId}`;

/** 함께 쓰는데 일행 목록에 내 이름이 없을 때 맞추게 한다 (지출과 정산은 일행 이름으로 이어진다) */
export default function WhoAmI({ trip }: { trip: Trip }) {
  const shared = useSync((s) => s.mode === 'shared');
  const updateTrip = useApp((s) => s.updateTrip);
  const [skipped, setSkipped] = useState(() => !!localStorage.getItem(skipKey(trip.id)));
  const me = getMe().name;
  if (!shared || !me || skipped || trip.travelers.includes(me)) return null;

  const apply = (msg: string, recipe: (t: Trip) => void) => {
    updateTrip(trip.id, recipe);
    toast(msg, 'success', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
  };

  return (
    <section className="card border-amber-300 p-4 dark:border-amber-800">
      <p className="text-sm font-semibold">일행 목록에 내 이름({me})이 없어요</p>
      <p className="mt-0.5 text-xs text-slate-500">지출과 정산은 일행 이름으로 계산해요. 이 중에 내가 있으면 골라 주세요. 이미 적은 지출의 이름도 함께 바뀌어요.</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {trip.travelers.map((n) => (
          <button key={n} className="chip" onClick={() => apply(`'${n}'${josa(n, '을/를')} '${me}'${josa(me, '으로/로')} 바꿨어요`, (t) => renamePeople(t, { [n]: me }))}>
            내가 {n}
          </button>
        ))}
        <button className="chip" onClick={() => apply(`일행에 '${me}'${josa(me, '을/를')} 넣었어요`, (t) => void t.travelers.push(me))}>
          새 일행으로 추가
        </button>
        <button
          className="px-2 text-xs text-slate-500 underline underline-offset-2"
          onClick={() => {
            localStorage.setItem(skipKey(trip.id), '1');
            setSkipped(true);
          }}
        >
          같이 안 가요
        </button>
      </div>
    </section>
  );
}
