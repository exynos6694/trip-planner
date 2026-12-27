import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Trash2, WifiOff } from 'lucide-react';
import type { Trip } from '../types';
import { toast } from '../store';
import { useOnline } from '../hooks/useOnline';
import { cancelOfflineSave, deleteOfflineMap, offlineStale, offlineSupported, planTiles, saveOfflineMap, useOfflineMap } from '../lib/offlineMap';
import { Modal } from './ui';

const fmtMB = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`);
const fmtWhen = (at: number) => {
  const d = new Date(at);
  return `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 여행 지역 지도를 기기에 담아 두는 창 */
export default function OfflineMapDialog({ trip }: { trip: Trip }) {
  const { open, meta, job } = useOfflineMap();
  const online = useOnline();
  const [error, setError] = useState('');
  const saved = meta[trip.id];
  const count = useMemo(() => (open ? planTiles(trip).length : 0), [open, trip]);
  const stale = useMemo(() => (open ? offlineStale(trip, saved) : false), [open, trip, saved]);
  const places = trip.days.reduce((s, d) => s + d.places.length, 0) + trip.wishlist.length;
  const close = () => useOfflineMap.setState({ open: false });
  const busy = !!job;

  const save = async () => {
    setError('');
    try {
      const m = await saveOfflineMap(trip);
      if (m) toast(`지도를 저장했어요 (${fmtMB(m.bytes)})`, 'success');
    } catch (e) {
      setError(e instanceof Error && !/fetch/i.test(e.message) ? e.message : '지도를 받지 못했어요. 인터넷 연결을 확인해 주세요.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="오프라인 지도"
      footer={
        busy ? (
          <button className="btn-ghost" onClick={cancelOfflineSave}>
            그만 받기
          </button>
        ) : (
          <>
            {saved && (
              <button
                className="btn-ghost mr-auto text-rose-600 dark:text-rose-300"
                onClick={() => {
                  if (!confirm('이 기기에 저장한 지도를 지울까요?')) return;
                  void deleteOfflineMap().then(() => toast('저장한 지도를 지웠어요'));
                }}
              >
                <Trash2 size={15} /> 지우기
              </button>
            )}
            <button className="btn-primary" disabled={!online || !offlineSupported()} onClick={save}>
              <Download size={15} /> {saved ? (stale ? '바뀐 지역 추가로 받기' : '다시 받기') : '이 기기에 저장'}
            </button>
          </>
        )
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          일정과 찜한 장소 {places}곳 둘레의 지도를 이 기기에 담아 둬요. 인터넷이 끊겨도 지도 탭에서 핀과 동선, 길 이름을 볼 수 있어요.
        </p>
        {saved && !busy && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">저장돼 있어요 · {fmtMB(saved.bytes)}</p>
              <p className="text-xs opacity-80">
                {fmtWhen(saved.at)}에 받음 · 지도 조각 {saved.tiles.toLocaleString()}개
              </p>
              {stale && <p className="mt-1 text-xs font-semibold">그 뒤로 일정이 바뀌었어요. 다시 받으면 새 지역만 추가돼요.</p>}
            </div>
          </div>
        )}
        {busy && job && (
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div className="h-full bg-brand-600 transition-[width] dark:bg-brand-400" style={{ width: `${job.total ? (job.done / job.total) * 100 : 0}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              받는 중 {job.done.toLocaleString()} / {job.total.toLocaleString()} · {fmtMB(job.bytes)}. 이 창을 닫아도 계속 받아요.
            </p>
          </div>
        )}
        {!saved && !busy && (
          <p className="text-xs text-slate-500">
            지도 조각 약 {count.toLocaleString()}개, 대략 {Math.max(1, Math.round((count * 150) / 1024))}MB 안팎이에요. 와이파이에서 받는 걸 권해요.
          </p>
        )}
        {!online && (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <WifiOff size={14} /> 지금은 오프라인이라 새로 받을 수 없어요.
          </p>
        )}
        {!offlineSupported() && <p className="text-xs text-amber-700 dark:text-amber-300">이 브라우저(또는 http 주소)에서는 저장할 수 없어요. https 주소로 열어 주세요.</p>}
        {error && <p className="text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p>}
        <ul className="list-disc space-y-1 pl-4 text-xs text-slate-500">
          <li>오프라인에서는 무료 지도(OpenStreetMap)로 보여요. 구글 지도는 저장할 수 없어요.</li>
          <li>장소 검색, 새 경로 계산, 날씨는 인터넷이 있어야 해요. 이미 계산된 동선과 이동 시간은 그대로 보여요.</li>
          <li>오프라인에서 고친 일정은 다시 연결되면 자동으로 올라가요.</li>
        </ul>
      </div>
    </Modal>
  );
}
