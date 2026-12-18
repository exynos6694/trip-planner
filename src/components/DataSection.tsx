import { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import { toast, useApp } from '../store';
import { exportTripsJSON, parseImportFile } from '../lib/exporters';
import { listDeleted, restoreDeleted, useSync, type DeletedTrip } from '../lib/sync';
import { planImport } from '../lib/trip';
import { fmtRange } from '../lib/utils';
import { Spinner } from './ui';
import { Section } from './SettingsParts';

const daysLeft = (deletedAt: number) => Math.max(0, Math.ceil((deletedAt + 30 * 86400e3 - Date.now()) / 86400e3));

/** 함께 쓰기: 서버가 30일 보관하는 지운 여행을 되살린다 */
function DeletedTrips() {
  const joined = useSync((s) => s.joined);
  const tripCount = useApp((s) => s.trips.length);
  const [list, setList] = useState<DeletedTrip[] | null>(null);
  const [busy, setBusy] = useState('');

  // 여행 수가 바뀌면(누가 지우거나 되살리면) 목록을 다시 받는다
  useEffect(() => {
    if (!joined) return;
    let alive = true;
    listDeleted()
      .then((l) => alive && setList(l))
      .catch(() => alive && setList(null));
    return () => {
      alive = false;
    };
  }, [joined, tripCount]);

  if (!list?.length) return null;
  return (
    <div>
      <p className="text-sm font-semibold">지운 여행</p>
      <p className="mt-0.5 text-xs text-slate-500">지운 뒤 30일 동안 되살릴 수 있어요. 되살리면 모두의 화면에 다시 나타나요.</p>
      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {list.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {d.emoji} {d.title || '이름 없는 여행'}
              </p>
              <p className="truncate text-xs text-slate-500">
                {d.startDate && d.endDate ? `${fmtRange(d.startDate, d.endDate)} · ` : ''}장소 {d.places}곳 · {d.deletedBy ? `${d.deletedBy}님이 지움 · ` : ''}
                {daysLeft(d.deletedAt)}일 남음
              </p>
            </div>
            <button
              className="btn-outline shrink-0 py-1.5"
              disabled={!!busy}
              onClick={async () => {
                setBusy(d.id);
                try {
                  await restoreDeleted(d.id);
                  setList((l) => l?.filter((x) => x.id !== d.id) ?? null);
                  toast(`'${d.title}' 여행을 되살렸어요`, 'success');
                } catch (e) {
                  toast((e as Error).message, 'error');
                } finally {
                  setBusy('');
                }
              }}
            >
              {busy === d.id ? <Spinner /> : <RotateCcw size={15} />} 되살리기
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 설정의 '데이터' 영역: 백업, 불러오기, 지운 여행 되살리기 */
export default function DataSection({ shared }: { shared: boolean }) {
  const trips = useApp((s) => s.trips);
  const replaceAll = useApp((s) => s.replaceAll);
  const fileRef = useRef<HTMLInputElement>(null);

  const importFile = async (f: File) => {
    try {
      const list = await parseImportFile(f);
      const plan = planImport(trips, list, shared);
      if (plan.replaced && !confirm(`이미 있는 여행 ${plan.replaced}개를 백업 파일의 내용으로 바꿀까요? 지금 내용은 사라져요.`)) return;
      if (shared && !confirm(`여행 ${plan.added + plan.copied}개를 추가할까요? 함께 보는 모든 사람의 화면에 나타나요.${plan.copied ? `\n이미 있는 여행 ${plan.copied}개는 지금 일정을 덮지 않고 '(백업)' 복사본으로 추가돼요.` : ''}`)) return;
      replaceAll(plan.trips);
      toast(`${list.length}개 여행을 불러왔어요`, 'success');
    } catch {
      toast('파일을 읽을 수 없어요', 'error');
    }
  };

  return (
    <Section title="데이터" desc={shared ? `여행 ${trips.length}개가 서버에 함께 저장돼요. (서버가 매일 자동 백업해요)` : `여행 ${trips.length}개가 이 브라우저에 저장되어 있어요.`}>
      <div className="flex flex-wrap gap-2">
        <button className="btn-outline" onClick={() => exportTripsJSON(trips, 'trip-planner-backup')} disabled={!trips.length}>
          <Download size={15} /> 전체 백업
        </button>
        <button className="btn-outline" onClick={() => fileRef.current?.click()}>
          <Upload size={15} /> 백업 불러오기
        </button>
        {/* 함께 쓰는 중에는 모두의 일정이 지워지므로 숨긴다 */}
        {!shared && (
          <button
            className="btn-danger"
            onClick={() => {
              if (!confirm('모든 여행을 삭제할까요? 되돌릴 수 없어요. (먼저 백업을 권장해요)')) return;
              replaceAll([]);
              toast('모든 여행을 삭제했어요');
            }}
            disabled={!trips.length}
          >
            <Trash2 size={15} /> 전체 삭제
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importFile(f);
          }}
        />
      </div>
      {shared && <DeletedTrips />}
    </Section>
  );
}
