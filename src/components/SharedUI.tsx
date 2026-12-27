import { useState } from 'react';
import { CloudOff, Loader2 } from 'lucide-react';
import type { Trip } from '../types';
import { toast, useApp } from '../store';
import { useSync, join } from '../lib/sync';
import { getMe } from '../lib/me';
import { nav } from '../hooks/useHash';
import { clsx, josa } from '../lib/utils';
import { Modal } from './ui';

/** 공유 모드 상태 표시 (함께 보는 중 / 저장 중 / 오프라인) */
export function SyncBadge({ className }: { className?: string }) {
  const { mode, joined, online, pending } = useSync();
  if (mode !== 'shared' || !joined) return null;
  const state = !online ? 'off' : pending > 0 ? 'saving' : 'ok';
  return (
    <button
      className={clsx(
        'mr-1 flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold',
        state === 'off' && 'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-200',
        state === 'saving' && 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300',
        state === 'ok' && 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300',
        className,
      )}
      title={state === 'off' ? '서버에 연결되지 않았어요. 고친 내용은 연결되면 저장돼요.' : `${getMe().name}${josa(getMe().name, '으로/로')} 참여 중 · 고친 내용은 모두에게 바로 보여요`}
      onClick={() => nav('/settings')}
    >
      {state === 'off' ? <CloudOff size={12} /> : state === 'saving' ? <Loader2 size={12} className="animate-spin" /> : <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
      <span className="hidden sm:inline">{state === 'off' ? '오프라인' : state === 'saving' ? '저장 중' : getMe().name}</span>
    </button>
  );
}

/** 여행을 지울지 묻고 지운다. 지웠으면 true. 함께 쓰는 중이면 모두에게서 사라진다는 것과 되살리는 방법을 알린다 */
export const askDelete = (trip: Trip) => {
  const shared = useSync.getState().mode === 'shared';
  const ok = confirm(
    shared
      ? `'${trip.title}' 여행을 지울까요?\n함께 보는 모든 사람의 화면에서도 사라져요. 30일 안에는 설정의 '지운 여행'에서 되살릴 수 있어요.`
      : `'${trip.title}' 여행을 지울까요?`,
  );
  if (!ok) return false;
  useApp.getState().deleteTrip(trip.id);
  if (shared) toast("여행을 지웠어요. 설정의 '지운 여행'에서 되살릴 수 있어요.", 'info', { label: '설정', run: () => nav('/settings') });
  else toast('여행을 지웠어요', 'info', { label: '되돌리기', run: () => useApp.getState().addTrip(trip) });
  return true;
};

/** 추가한 사람 이름 */
export function By({ name, className }: { name?: string; className?: string }) {
  if (!name) return null;
  return (
    <span className={clsx('inline-flex shrink-0 items-center rounded border border-slate-200 px-1 text-[10px] font-medium leading-[15px] text-slate-500 dark:border-slate-700 dark:text-slate-400', className)} title={`${name}님이 추가`}>
      {name}
    </span>
  );
}

/** 처음 접속할 때 이름(과 입장 코드)을 정한다 */
export function JoinGate() {
  const { mode, joined, needCode, joinError } = useSync();
  const me = getMe();
  const [name, setName] = useState(me.name);
  const [code, setCode] = useState(me.code);
  const [busy, setBusy] = useState(false);
  const askCode = needCode && (!me.code || !!joinError);
  const open = mode === 'shared' && !joined && (!me.name || askCode);
  if (!open) return null;

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await join(name, askCode ? code : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open ownBack onClose={() => {}} title="함께 짜는 여행">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          모두가 같은 일정을 보고 함께 고쳐요. 내가 추가한 장소나 경비에는 이 이름이 붙어요.
        </p>
        <div>
          <label className="label">내 이름</label>
          <input className="input" autoFocus maxLength={20} placeholder="예: 민수" value={name} onChange={(e) => setName(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">준비물 체크가 이름별로 따로 기록돼요. 다른 사람과 겹치지 않는 이름으로 정해 주세요.</p>
        </div>
        {askCode && (
          <div>
            <label className="label">입장 코드</label>
            <input className="input font-mono" autoCapitalize="off" autoCorrect="off" placeholder="초대받은 코드" value={code} onChange={(e) => setCode(e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">초대 링크로 들어오면 자동으로 채워져요.</p>
          </div>
        )}
        {joinError && <p className="text-sm text-rose-600">{joinError}</p>}
        <button className="btn-primary w-full" disabled={busy || !name.trim() || (askCode && !code.trim())}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : null} 시작하기
        </button>
      </form>
    </Modal>
  );
}
