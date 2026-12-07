import { lazy, Suspense, useEffect, useState } from 'react';
import type { Trip } from '../types';
import { googleEnabledOf, useApp, useMaps } from '../store';
import { nav } from '../hooks/useHash';
import { clsx } from '../lib/utils';
import { gAllow } from '../lib/gquota';
import TripMap from './TripMap';
import { Spinner } from './ui';

// 무료 지도 엔진(MapLibre)은 지도를 열 때만 불러온다
const FreeMap = lazy(() => import('./FreeMap'));

/** 설정에 따라 구글 지도 또는 무료 지도(OpenFreeMap) */
export default function MapView({ trip, className }: { trip: Trip; className?: string }) {
  const settings = useApp((s) => s.settings);
  const status = useMaps((s) => s.status);
  const wantGoogle = googleEnabledOf(settings);
  const tryGoogle = wantGoogle && status !== 'error';
  // 구글 지도는 열 때마다 1건으로 센다 → 함께 쓰는 키면 서버에 먼저 기록
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!tryGoogle) {
      setAllowed(null);
      return;
    }
    let alive = true;
    setAllowed(null);
    void gAllow('map').then((ok) => {
      if (!alive) return;
      setAllowed(ok);
      // 이번 달 지도 한도에 닿음 → 구글을 끄고 무료 지도로 (검색도 함께 무료로)
      if (!ok) useApp.setState((s) => ({ settings: { ...s.settings } }));
    });
    return () => {
      alive = false;
    };
  }, [tryGoogle]);
  if (tryGoogle && allowed === true) return <TripMap trip={trip} className={className} />;
  if (tryGoogle && allowed === null) return <Loading className={className} />;

  const notice =
    wantGoogle && status === 'error' ? (
      <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 shadow-sm dark:bg-amber-950/80 dark:text-amber-200">
        구글 지도를 불러오지 못해 무료 지도로 보여줘요.{' '}
        <button className="font-semibold underline" onClick={() => nav('/settings')}>
          설정 확인
        </button>
      </div>
    ) : undefined;

  return (
    <Suspense fallback={<Loading className={className} />}>
      <FreeMap trip={trip} className={className} notice={notice} />
    </Suspense>
  );
}

const Loading = ({ className }: { className?: string }) => (
  <div className={clsx('grid place-items-center bg-slate-100 dark:bg-slate-900', className)}>
    <Spinner size={24} className="text-slate-400" />
  </div>
);
