import { useEffect, useRef, useState } from 'react';
import { Send, Square, Trash2, X, Plus, Settings, MapPin, Radar } from 'lucide-react';
import type { ChatMsg, Trip } from '../types';
import { toast, useApp, useUI } from '../store';
import { aiConfigured, runAI, PROVIDER_META } from '../lib/ai';
import { chatSystem, parsePlacesBlocks, QUICK_PROMPTS, resolveAIPlace, type AIPlace } from '../lib/prompts';
import { addPlace, defaultDayIndex } from '../lib/actions';
import { CATEGORY_META, uid, clsx } from '../lib/utils';
import { Markdown, Spinner } from './ui';
import { nav } from '../hooks/useHash';
import { useSync } from '../lib/sync';
import { askGrok, recentWindow, tidyCitations } from '../lib/grok';

export default function ChatPanel({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const updateTrip = useApp((s) => s.updateTrip);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  // Grok 실시간 검색: 서버에 xAI 키가 있으면 X·웹을 찾아보고 출처와 함께 답한다
  const grokOn = useSync((s) => s.grok);
  const [live, setLive] = useState(false);
  const useGrok = grokOn && live;
  const ready = aiConfigured(settings) || useGrok;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [trip.chat.length, streaming]);

  const pushMsg = (m: ChatMsg) =>
    updateTrip(trip.id, (t) => void t.chat.push(m), { undoable: false });

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || streaming != null) return;
    if (!ready) {
      toast('설정에서 AI API 키를 먼저 입력해 주세요', 'error');
      return;
    }
    setInput('');
    const userMsg: ChatMsg = { id: uid(), role: 'user', content: q, at: Date.now() };
    pushMsg(userMsg);
    const history = [...trip.chat.filter((m) => !m.error).slice(-16), userMsg].map((m) => ({ role: m.role, content: m.content }));
    const ac = new AbortController();
    abortRef.current = ac;
    setStreaming('');
    try {
      const fresh = useApp.getState().trips.find((t) => t.id === trip.id) ?? trip;
      let full: string;
      if (useGrok) {
        const r = await askGrok(
          {
            mode: 'chat',
            system: `${chatSystem(fresh)}\n\n[실시간 검색] X 게시물과 웹을 찾아 최신 정보로 답해. 영업시간·휴무·대기줄·행사처럼 바뀌는 정보는 언제 기준인지 밝히고, 찾지 못했으면 솔직히 말해.`,
            messages: history,
            search: recentWindow(),
          },
          ac.signal,
        );
        full = tidyCitations(r.text);
        if (r.citations.length && !/\]\(https?:/.test(full)) full += `\n\n출처: ${r.citations.slice(0, 5).map((u, i) => `[${i + 1}](${u})`).join(' ')}`;
        full += `\n\n*Grok 실시간 검색${r.searched?.posts ? ` · X 게시물 ${r.searched.posts}개` : ''}${r.searched?.web ? ` · 웹 검색 ${r.searched.web}회` : ''}*`;
      } else {
        full = await runAI(settings, {
          system: chatSystem(fresh),
          messages: history,
          signal: ac.signal,
          onText: (_, f) => setStreaming(f),
        });
      }
      pushMsg({ id: uid(), role: 'assistant', content: full || '(빈 응답)', at: Date.now() });
    } catch (e) {
      const partial = streamingRef.current;
      if (ac.signal.aborted || (e as Error).name === 'AbortError') {
        if (partial) pushMsg({ id: uid(), role: 'assistant', content: partial + '\n\n_(중단됨)_', at: Date.now() });
      } else {
        pushMsg({ id: uid(), role: 'assistant', content: `오류: ${(e as Error).message}`, at: Date.now(), error: true });
      }
    } finally {
      setStreaming(null);
      abortRef.current = null;
    }
  };

  // 중단 시 부분 응답 보존용
  const streamingRef = useRef<string | null>(null);
  streamingRef.current = streaming;

  return (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900">
      <div className="safe-top flex items-center gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <p className="display text-[17px]">여행 비서</p>
          <p className="truncate text-[11px] text-slate-500">
            {useGrok ? 'Grok (xAI) · X·웹 실시간 검색' : ready ? `${PROVIDER_META[settings.aiProvider].label} · ${settings.aiModels[settings.aiProvider]}` : 'API 키 필요'}
          </p>
        </div>
        {trip.chat.length > 0 && (
          <button
            className="icon-btn"
            title="대화 지우기"
            onClick={() => confirm('대화 내용을 모두 지울까요?') && updateTrip(trip.id, (t) => void (t.chat = []), { undoable: false })}
          >
            <Trash2 size={17} />
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="닫기">
          <X size={19} />
        </button>
      </div>

      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!ready && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-semibold">AI 모델을 연결해 주세요</p>
            <p className="mt-1">BAZE 키(또는 Claude, GPT, Gemini 키)를 설정에 넣으면 이 여행에 대해 무엇이든 물어볼 수 있어요.</p>
            <button className="btn-primary mt-3" onClick={() => nav('/settings')}>
              <Settings size={15} /> 설정으로
            </button>
          </div>
        )}
        {ready && trip.chat.length === 0 && streaming == null && (
          <div className="pt-4 text-center">
            <p className="display text-lg">무엇이든 물어보세요</p>
            <p className="mt-1 text-sm text-slate-500">지금 일정을 보고 답해요. 추천 장소는 버튼 한 번으로 일정에 넣을 수 있어요.</p>
          </div>
        )}
        {trip.chat.map((m) => (
          <Bubble key={m.id} trip={trip} msg={m} />
        ))}
        {streaming != null && (
          <Bubble trip={trip} msg={{ id: 'live', role: 'assistant', content: streaming, at: Date.now() }} live />
        )}
        <div ref={endRef} />
      </div>

      <div className="safe-bottom border-t border-slate-200 dark:border-slate-800">
        {grokOn && (
          <div className="flex items-center gap-2 px-3 pt-2.5 text-xs">
            <button
              type="button"
              onClick={() => setLive((v) => !v)}
              className={clsx(
                'flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold transition-colors',
                live
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300',
              )}
              aria-pressed={live}
            >
              <Radar size={12} /> Grok 실시간 검색 {live ? '켜짐' : '꺼짐'}
            </button>
            <span className="truncate text-slate-400">{live ? 'X 게시물·웹을 찾아보고 출처와 함께 답해요' : '켜면 지금 상황(휴무·대기줄·행사)을 찾아봐요'}</span>
          </div>
        )}
        {ready && (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pt-2.5">
            {QUICK_PROMPTS.map((p) => (
              <button key={p} className="chip shrink-0 px-2.5 py-1 text-xs" onClick={() => send(p)} disabled={streaming != null}>
                {p}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex items-end gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            className="input max-h-36 min-h-[42px] resize-none py-2.5"
            rows={1}
            placeholder={ready ? '예: 2일차 저녁에 갈 만한 이자카야 추천해줘' : '설정에서 API 키를 입력하세요'}
            value={input}
            disabled={!ready}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(144, e.target.scrollHeight)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
          />
          {streaming != null ? (
            <button type="button" className="btn-outline h-[42px] w-[42px] px-0" onClick={() => abortRef.current?.abort()} aria-label="중단">
              <Square size={15} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="btn-primary h-[42px] w-[42px] px-0" disabled={!input.trim() || !ready} aria-label="보내기">
              <Send size={16} />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function Bubble({ trip, msg, live }: { trip: Trip; msg: ChatMsg; live?: boolean }) {
  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-slate-900 px-3.5 py-2 text-sm text-white dark:bg-slate-100 dark:text-slate-900">
          {msg.content}
        </div>
      </div>
    );
  }
  const { clean, places } = parsePlacesBlocks(msg.content);
  return (
    <div className="flex gap-2">
      <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-slate-300 text-[10px] font-bold tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
        AI
      </div>
      <div className="min-w-0 flex-1">
        <div className={clsx('rounded-2xl rounded-tl-sm border px-3.5 py-2 text-sm', msg.error ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300' : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60')}>
          {clean ? <Markdown text={clean} /> : live ? <Spinner className="my-1 text-slate-400" /> : null}
          {live && clean && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-slate-400 align-middle" />}
        </div>
        {!live && places.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {places.map((p, i) => (
              <SuggestedPlace key={i} trip={trip} p={p} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function SuggestedPlace({ trip, p }: { trip: Trip; p: AIPlace }) {
  const settings = useApp((s) => s.settings);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const cat = CATEGORY_META[(p.category as keyof typeof CATEGORY_META) in CATEGORY_META ? (p.category as keyof typeof CATEGORY_META) : 'etc'];
  const target = p.day && p.day >= 1 && p.day <= trip.days.length ? p.day - 1 : defaultDayIndex(trip);

  const resolve = async () => {
    const near = trip.days[target]?.places[0] ?? trip.destination;
    return resolveAIPlace(p, near, settings.defaultDuration);
  };

  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
      <span className="text-lg">{cat.emoji}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{p.name}</p>
        {p.memo && <p className="truncate text-xs text-slate-500">{p.memo}</p>}
      </div>
      <button
        className="icon-btn h-8 w-8"
        title="지도에서 보기"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const place = await resolve();
          setBusy(false);
          if (!place) return toast('지도에서 장소를 찾지 못했어요', 'error');
          useUI.getState().set({ preview: place, selectedPlaceId: null, mobileTab: 'map' });
          useUI.getState().focusOn(place.lat, place.lng, 16);
        }}
      >
        <MapPin size={15} />
      </button>
      <button
        className={clsx('btn py-1.5 text-xs', added ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'btn-soft')}
        disabled={busy || added}
        onClick={async () => {
          setBusy(true);
          try {
            const place = await resolve();
            if (!place) return toast(`'${p.name}'을(를) 지도에서 찾지 못했어요`, 'error');
            addPlace(trip.id, place, target);
            setAdded(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner size={13} /> : added ? '추가됨' : <><Plus size={13} /> {target + 1}일차</>}
      </button>
    </div>
  );
}
