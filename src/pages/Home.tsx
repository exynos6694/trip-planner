import { useRef, useState } from 'react';
import { Plus, Settings, Upload, MoreHorizontal, Copy, Trash2, Download, ArrowRight, Luggage } from 'lucide-react';
import { SyncBadge, deleteWarning } from '../components/SharedUI';
import { engineOf, mapsKeyOf, toast, useApp, useMaps } from '../store';
import { nav } from '../hooks/useHash';
import TripForm from '../components/TripForm';
import AIPlanner from '../components/AIPlanner';
import { Menu } from '../components/ui';
import { cloneTrip } from '../lib/trip';
import { dDay, fmtRange, clsx, today, parseDate } from '../lib/utils';
import { exportTripsJSON, parseImportFile } from '../lib/exporters';
import { sampleTrip } from '../lib/sample';
import { aiConfigured } from '../lib/ai';
import type { Trip } from '../types';

export default function Home() {
  const trips = useApp((s) => s.trips);
  const settings = useApp((s) => s.settings);
  const addTrip = useApp((s) => s.addTrip);
  const deleteTrip = useApp((s) => s.deleteTrip);
  const mapsStatus = useMaps((s) => s.status);
  const [formOpen, setFormOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const order = (t: Trip) => {
    const d = dDay(t.startDate, t.endDate).state;
    return d === 'ongoing' ? 0 : d === 'upcoming' ? 1 : 2;
  };
  const sorted = [...trips].sort((a, b) => order(a) - order(b) || (order(a) === 2 ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate)));

  const onImport = async (f: File) => {
    try {
      const list = await parseImportFile(f);
      const ids = new Set(useApp.getState().trips.map((t) => t.id));
      list.forEach((t) => addTrip(ids.has(t.id) ? { ...cloneTrip(t), title: t.title } : t));
      toast(`${list.length}개 여행을 가져왔어요`, 'success');
    } catch {
      toast('파일을 읽을 수 없어요', 'error');
    }
  };

  // 구글 지도를 골랐는데 키가 없거나 실패했을 때만 안내 (기본은 무료 지도라 안내 없음)
  const mapsIssue = engineOf(settings) === 'google' && (!mapsKeyOf(settings) || mapsStatus === 'error');
  const hasAI = aiConfigured(settings);

  const t0 = parseDate(today());
  const todayLabel = `${t0.getFullYear()}년 ${t0.getMonth() + 1}월 ${t0.getDate()}일 ${'일월화수목금토'[t0.getDay()]}요일`;

  return (
    <div className="min-h-full">
      <header className="safe-top sticky top-0 z-20 border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-5xl items-center gap-1 px-4 py-2.5 sm:px-6">
          <img src="/icon.svg" alt="" className="mr-1.5 h-7 w-7 rounded-md" />
          <h1 className="display flex-1 text-[19px]">여행 플래너</h1>
          <SyncBadge />
          <button className="icon-btn" title="가져오기" onClick={() => fileRef.current?.click()}>
            <Upload size={18} />
          </button>
          <button className="icon-btn" title="설정" onClick={() => nav('/settings')}>
            <Settings size={18} />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImport(f);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-24 pt-8 sm:px-6 sm:pt-12">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b-2 border-slate-900 pb-4 dark:border-slate-200">
          <div>
            <p className="eyebrow">{todayLabel}</p>
            <h2 className="display mt-1.5 text-[32px] leading-none sm:text-[40px]">
              내 여행{trips.length > 0 && <span className="ml-2 font-sans text-lg font-medium tracking-normal text-slate-400">{trips.length}</span>}
            </h2>
          </div>
          <div className="flex gap-2">
            <button className="btn-outline" onClick={() => setAiOpen(true)}>
              AI로 일정 짜기
            </button>
            <button className="btn-primary" onClick={() => setFormOpen(true)}>
              <Plus size={16} /> 새 여행
            </button>
          </div>
        </div>

        {(mapsIssue || !hasAI) && (
          <div className="divide-y divide-slate-200 border-b border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {mapsIssue && (
              <Notice
                title={mapsStatus === 'error' ? '구글 지도 키를 확인하세요' : '구글 지도 키가 없어요'}
                desc={
                  mapsStatus === 'error'
                    ? '키 인증에 실패해 무료 지도로 보여주고 있어요.'
                    : '지금은 무료 지도를 쓰고 있어요. 키를 넣거나 무료 지도로 바꾸세요.'
                }
              />
            )}
            {!hasAI && <Notice title="AI가 꺼져 있어요" desc="설정에서 BAZE 키(또는 Claude · GPT · Gemini 키)를 넣으면 일정 짜기와 여행 비서를 쓸 수 있어요." />}
          </div>
        )}

        {sorted.length === 0 ? (
          <div className="py-16 text-center">
            <Luggage size={30} strokeWidth={1.4} className="mx-auto text-slate-400" />
            <p className="display mt-4 text-xl">아직 계획한 여행이 없어요</p>
            <p className="mt-1.5 text-sm text-slate-500">새 여행을 만들거나, 예시로 오사카 2박 3일 일정을 열어 보세요.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button className="btn-primary" onClick={() => setFormOpen(true)}>
                <Plus size={16} /> 새 여행
              </button>
              <button
                className="btn-outline"
                onClick={() => {
                  const t = sampleTrip(settings.homeCurrency);
                  addTrip(t);
                  nav(`/trip/${t.id}`);
                }}
              >
                예시 일정 보기
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sorted.map((t) => (
              <TripCard
                key={t.id}
                trip={t}
                onDuplicate={() => {
                  addTrip(cloneTrip(t));
                  toast('복제했어요', 'success');
                }}
                onDelete={() => {
                  if (!confirm(`'${t.title}' 여행을 삭제할까요?\n삭제하면 되돌릴 수 없어요.${deleteWarning()}`)) return;
                  deleteTrip(t.id);
                  toast('삭제했어요');
                }}
              />
            ))}
          </div>
        )}
      </main>

      <TripForm open={formOpen} onClose={() => setFormOpen(false)} />
      <AIPlanner open={aiOpen} onClose={() => setAiOpen(false)} />
    </div>
  );
}

function Notice({ title, desc }: { title: string; desc: string }) {
  return (
    <button onClick={() => nav('/settings')} className="group flex w-full items-center gap-4 py-3 text-left">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
      <span className="min-w-0 flex-1 text-sm">
        <b className="font-semibold">{title}</b> <span className="text-slate-500">{desc}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-slate-500 group-hover:text-slate-900 dark:group-hover:text-slate-100">
        설정 <ArrowRight size={14} />
      </span>
    </button>
  );
}

function TripCard({ trip, onDuplicate, onDelete }: { trip: Trip; onDuplicate: () => void; onDelete: () => void }) {
  const d = dDay(trip.startDate, trip.endDate);
  const places = trip.days.reduce((s, x) => s + x.places.length, 0);
  const [imgOk, setImgOk] = useState(true);
  const big = d.state === 'upcoming' ? d.label : d.state === 'ongoing' ? '여행 중' : '다녀옴';
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => nav(`/trip/${trip.id}`)}
      onKeyDown={(e) => e.key === 'Enter' && nav(`/trip/${trip.id}`)}
      className={clsx('card group cursor-pointer overflow-hidden transition-colors hover:border-slate-400 dark:hover:border-slate-600', d.state === 'past' && 'opacity-75')}
    >
      {trip.coverUrl && imgOk && (
        <div className="h-32 overflow-hidden border-b border-slate-200 dark:border-slate-800">
          <img src={trip.coverUrl} alt="" className="h-full w-full object-cover" onError={() => setImgOk(false)} />
        </div>
      )}
      <div className="flex items-start gap-3 px-4 pb-3 pt-4">
        <div className="min-w-0 flex-1">
          <p className="eyebrow truncate">
            {trip.destination.name} · {trip.days.length > 1 ? `${trip.days.length - 1}박 ${trip.days.length}일` : '당일'}
          </p>
          <h3 className="display mt-1.5 line-clamp-2 text-[21px] leading-snug">{trip.title}</h3>
        </div>
        <div className="-mr-2 -mt-1.5 flex flex-col items-end" onClick={(e) => e.stopPropagation()}>
          <Menu
            trigger={
              <button className="icon-btn h-8 w-8" aria-label="더보기">
                <MoreHorizontal size={17} />
              </button>
            }
            items={[
              { label: '복제', icon: <Copy size={15} />, onClick: onDuplicate },
              { label: 'JSON으로 내보내기', icon: <Download size={15} />, onClick: () => exportTripsJSON([trip], trip.title) },
              'sep',
              { label: '삭제', icon: <Trash2 size={15} />, onClick: onDelete, danger: true },
            ]}
          />
        </div>
      </div>
      {/* 절취선 */}
      <div className="relative mx-0 border-t border-dashed border-slate-300 dark:border-slate-700">
        <span className="absolute -left-[7px] -top-[7px] h-3.5 w-3.5 rounded-full border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950" />
        <span className="absolute -right-[7px] -top-[7px] h-3.5 w-3.5 rounded-full border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950" />
      </div>
      <div className="flex items-end gap-3 px-4 pb-4 pt-3">
        <dl className="grid flex-1 grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-[13px]">
          <dt className="text-slate-400">날짜</dt>
          <dd className="font-medium">{fmtRange(trip.startDate, trip.endDate)}</dd>
          <dt className="text-slate-400">일정</dt>
          <dd className="font-medium">
            장소 {places}곳 · {trip.travelers.length}명
          </dd>
        </dl>
        <span
          className={clsx(
            'display shrink-0 text-2xl leading-none',
            d.state === 'upcoming' ? 'text-brand-600 dark:text-brand-400' : d.state === 'ongoing' ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400',
          )}
        >
          {big}
        </span>
      </div>
    </div>
  );
}
