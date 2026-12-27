/**
 * 안드로이드에서 구글 지도의 '공유' → 이 앱을 고르면 `/?title=…&text=…`로 열린다 (vite.config.ts의 share_target, 홈 화면에 설치한 경우만).
 * 그 글을 꺼내고 주소는 원래대로 정리한다.
 */
export const takeShared = (): string | null => {
  if (typeof location === 'undefined' || !location.search) return null;
  const q = new URLSearchParams(location.search);
  // 안드로이드는 링크를 url이 아니라 text에 담아 보낸다. 앱마다 달라서 셋 다 본다
  const text = ['title', 'text', 'url'].map((k) => q.get(k)?.trim()).filter(Boolean).join('\n');
  if (!text) return null;
  history.replaceState(history.state, '', location.pathname + location.hash);
  return text;
};
