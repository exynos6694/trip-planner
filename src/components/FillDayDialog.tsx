import { useRef, useState } from 'react';
import { Modal, Spinner } from './ui';
import { toast, useApp, useUI } from '../store';
import { aiConfigured, extractJSON, runAI } from '../lib/ai';
import { fillDayPrompt, resolveMany, type AIPlace } from '../lib/prompts';
import { absorbMoves } from '../lib/moves';
import { uid } from '../lib/utils';
import type { Trip } from '../types';
import { nav } from '../hooks/useHash';

const IDEAS = ['현지 맛집 위주로', '비 오는 날 실내 위주', '쇼핑 많이', '여유롭게 카페 포함', '야경 명소 포함', '아이와 함께'];

export default function FillDayDialog({ trip, dayIndex, onClose }: { trip: Trip; dayIndex: number | null; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const updateTrip = useApp((s) => s.updateTrip);
  const [req, setReq] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const ac = useRef<AbortController | null>(null);

  const run = async () => {
    if (dayIndex == null) return;
    if (!aiConfigured(settings)) {
      toast('설정에서 AI API 키를 먼저 입력해 주세요', 'error');
      return nav('/settings');
    }
    const c = new AbortController();
    ac.current = c;
    const dayId = trip.days[dayIndex].id;
    setBusy('AI가 장소를 고르는 중…');
    try {
      const { system, user } = fillDayPrompt(trip, dayIndex, req);
      const text = await runAI(settings, { system, messages: [{ role: 'user', content: user }], json: true, signal: c.signal });
      const plan = extractJSON<{ title?: string; places: AIPlace[] }>(text);
      const list = plan.places || [];
      const near = trip.days[dayIndex].places[0] ?? trip.destination;
      const resolved = await resolveMany(list, near, (d, t) => setBusy(`지도에서 확인 중… ${d}/${t}`), settings.defaultDuration);
      if (c.signal.aborted) return;
      const ok = resolved.filter(Boolean);
      updateTrip(trip.id, (t) => {
        // 기다리는 사이 친구가 날짜를 줄여 그날이 없어졌으면 가고 싶은 곳에 둔다
        const day = t.days.find((d) => d.id === dayId);
        if (day && plan.title && !day.title) day.title = plan.title;
        ok.forEach((p) => (day?.places ?? t.wishlist).push({ ...p!, id: uid() }));
        absorbMoves(t);
      });
      useUI.getState().requestFit();
      toast(`${ok.length}곳을 추가했어요${resolved.length - ok.length ? ` (못 찾은 곳 ${resolved.length - ok.length})` : ''}`, 'success', {
        label: '실행취소',
        run: () => useApp.getState().undo(trip.id),
      });
      onClose();
    } catch (e) {
      if (!c.signal.aborted) toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={dayIndex != null}
      onClose={() => {
        ac.current?.abort();
        onClose();
      }}
      confirmClose={!!busy && 'AI가 장소를 찾는 중이에요. 그만둘까요?'}
      title={`${dayIndex != null ? `${dayIndex + 1}일차 ` : ''}AI로 채우기`}
      footer={
        <button className="btn-primary" onClick={run} disabled={!!busy}>
          {busy ? <Spinner /> : null} {busy ?? '추천받기'}
        </button>
      }
    >
      <p className="mb-2 text-sm text-slate-500">
        이미 넣은 장소는 그대로 두고, 동선에 맞춰 빈 시간을 채워요. 원하는 분위기가 있으면 적어 주세요.
      </p>
      <textarea className="input min-h-20" placeholder="예: 점심은 스시, 오후엔 쇼핑, 저녁엔 야경" value={req} onChange={(e) => setReq(e.target.value)} />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {IDEAS.map((i) => (
          <button key={i} className="chip px-2.5 py-1 text-xs" onClick={() => setReq((r) => (r ? `${r}, ${i}` : i))}>
            + {i}
          </button>
        ))}
      </div>
    </Modal>
  );
}
