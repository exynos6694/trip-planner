import { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { googleEnabledOf, mapsKeyOf, toast, useApp, useMaps } from './store';
import { useHash, nav } from './hooks/useHash';
import { useMedia } from './hooks/useMedia';
import { Toasts, Modal } from './components/ui';
import Home from './pages/Home';
import TripPage from './pages/TripPage';
import SettingsPage from './pages/SettingsPage';
import { decodeSettings, decodeShared } from './lib/exporters';
import type { Trip } from './types';
import { fmtRange } from './lib/utils';
import { initSync } from './lib/sync';
import { JoinGate } from './components/SharedUI';
import ShareIn from './components/ShareIn';
import ErrorBoundary from './components/ErrorBoundary';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

function useTheme() {
  const theme = useApp((s) => s.settings.theme);
  const prefersDark = useMedia('(prefers-color-scheme: dark)');
  const dark = theme === 'dark' || (theme === 'system' && prefersDark);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#131210' : '#f7f5f0'));
  }, [dark]);
  return dark;
}

function Router() {
  const path = useHash();
  const [seg0, seg1] = path.split('/');
  if (seg0 === 'trip' && seg1) return <TripPage id={seg1} />;
  if (seg0 === 'settings') return <SettingsPage />;
  if (seg0 === 'import' && seg1) return <ImportPage data={path.slice('import/'.length)} />;
  if (seg0 === 'setup' && seg1) return <SetupPage data={path.slice('setup/'.length)} />;
  return <Home />;
}

function ImportPage({ data }: { data: string }) {
  const [trip] = useState<Trip | null>(() => decodeShared(data));
  const addTrip = useApp((s) => s.addTrip);
  const exists = useApp((s) => s.trips.some((t) => t.id === trip?.id));
  if (!trip) {
    return (
      <Modal open ownBack onClose={() => nav('/')} title="공유 링크 오류">
        <p className="text-sm">링크가 손상되었거나 잘렸어요. 링크 전체를 복사했는지 확인해 주세요.</p>
      </Modal>
    );
  }
  const n = trip.days.reduce((s, d) => s + d.places.length, 0);
  return (
    <Modal
      open
      ownBack
      onClose={() => nav('/')}
      title="공유받은 여행"
      footer={
        <>
          <button className="btn-ghost" onClick={() => nav('/')}>
            취소
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              const t = exists ? { ...trip, id: crypto.randomUUID().slice(0, 12), title: `${trip.title} (공유본)` } : trip;
              addTrip(t);
              toast('내 여행에 추가했어요', 'success');
              nav(`/trip/${t.id}`);
            }}
          >
            내 여행에 추가
          </button>
        </>
      }
    >
      <div className="space-y-1">
        <p className="text-lg font-bold">
          {trip.emoji} {trip.title}
        </p>
        <p className="text-sm text-slate-500">
          {trip.destination.name} · {fmtRange(trip.startDate, trip.endDate)}
        </p>
        <p className="text-sm text-slate-500">
          {trip.days.length}일 · 장소 {n}곳 · 예약 {trip.reservations.length}건
        </p>
        {exists && <p className="pt-2 text-xs text-amber-600">이미 같은 여행이 있어요. 복사본으로 추가됩니다.</p>}
      </div>
    </Modal>
  );
}

function SetupPage({ data }: { data: string }) {
  const [s] = useState(() => decodeSettings(data));
  const setSettings = useApp((st) => st.setSettings);
  return (
    <Modal
      open
      ownBack
      onClose={() => nav('/')}
      title="설정 가져오기"
      footer={
        s && (
          <>
            <button className="btn-ghost" onClick={() => nav('/')}>
              취소
            </button>
            <button
              className="btn-primary"
              onClick={() => {
                setSettings(s);
                history.replaceState(null, '', location.pathname);
                toast('설정을 적용했어요. 새로고침합니다.', 'success');
                setTimeout(() => location.reload(), 600);
              }}
            >
              적용하기
            </button>
          </>
        )
      }
    >
      {s ? (
        <div className="space-y-2 text-sm">
          <p>다른 기기에서 보낸 설정(API 키 포함)을 이 기기에 적용할까요?</p>
          <ul className="list-disc pl-5 text-slate-500">
            <li>구글 지도 키: {s.mapsKey ? '있음' : '없음'}</li>
            <li>AI: {s.aiProvider} {s.aiKeys && Object.values(s.aiKeys).filter(Boolean).length}개 키</li>
          </ul>
          <p className="text-xs text-amber-600">본인이 보낸 링크가 아니라면 적용하지 마세요.</p>
        </div>
      ) : (
        <p className="text-sm">링크가 올바르지 않아요.</p>
      )}
    </Modal>
  );
}

/** 구글 지도를 고른 경우에만 구글 스크립트를 불러온다 (기본은 무료 지도) */
function MapsGate({ children }: { children: React.ReactNode }) {
  const settings = useApp((s) => s.settings);
  const key = googleEnabledOf(settings) ? mapsKeyOf(settings) : '';
  const setMaps = useMaps((s) => s.set);
  useEffect(() => {
    if (!key) {
      setMaps({ status: 'off' });
      return;
    }
    setMaps({ status: 'loading' });
    window.gm_authFailure = () => {
      setMaps({ status: 'error', error: 'API 키 인증 실패 (키·결제·리퍼러 제한·Maps JavaScript API 사용 설정을 확인하세요)' });
      toast('구글 지도 API 키 인증에 실패했어요. 설정을 확인해 주세요.', 'error');
    };
  }, [key, setMaps]);
  if (!key) return <>{children}</>;
  return (
    <APIProvider
      apiKey={key}
      language="ko"
      libraries={['places', 'routes', 'marker', 'geometry']}
      onLoad={() => setMaps({ status: 'ready' })}
      onError={(e) => setMaps({ status: 'error', error: String((e as Error)?.message ?? e) })}
    >
      {children}
    </APIProvider>
  );
}

export default function App() {
  useTheme();
  const route = useHash();
  useEffect(() => {
    void initSync();
  }, []);
  return (
    <MapsGate>
      <ErrorBoundary resetKey={route}>
        <Router />
      </ErrorBoundary>
      <JoinGate />
      <ShareIn />
      <Toasts />
    </MapsGate>
  );
}
