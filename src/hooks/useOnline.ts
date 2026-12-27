import { useEffect, useState, useSyncExternalStore } from 'react';
import { today } from '../lib/utils';

const subscribe = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};

/** 기기가 인터넷에 연결돼 있는지 */
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

/** 지금 시각 (기본 30초마다 갱신) */
export const useNow = (everyMs = 30_000) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, everyMs);
    // 화면을 다시 켰을 때 바로 맞춘다
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [everyMs]);
  return now;
};

/** 오늘 날짜(yyyy-mm-dd). 켜 둔 채 자정이 지나거나 다음 날 다시 열면 그때 화면을 새로 그린다 */
export const useToday = () => {
  const [date, setDate] = useState(today);
  useEffect(() => {
    const tick = () => setDate(today());
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return date;
};
