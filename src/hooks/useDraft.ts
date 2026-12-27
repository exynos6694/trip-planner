import { useEffect, useRef, useState } from 'react';

/**
 * 쓰는 동안의 글을 따로 들고 있다가 flush() 때 저장한다.
 * - 내가 고치지 않았으면 저장하지 않는다 (칸을 거치기만 해도 친구가 고친 글을 옛 글로 덮던 문제)
 * - 쓰지 않는 동안에는 밖에서 바뀐 값을 그대로 보여준다
 * - 칸을 벗어나지 않은 채 화면이 바뀌거나 앱이 뒤로 가도 저장한다 (아이폰은 다른 버튼을 눌러도 입력칸이 그대로 남아 있다)
 */
export const useDraft = (value: string, commit: (next: string, base: string) => void) => {
  /** null = 고치는 중이 아님 */
  const [draft, setDraft] = useState<string | null>(null);
  const cur = useRef({ draft: null as string | null, base: '', value, commit });
  useEffect(() => {
    cur.current.value = value;
    cur.current.commit = commit;
  });

  const api = useRef({
    edit: (text: string) => {
      const c = cur.current;
      if (c.draft === null) c.base = c.value;
      c.draft = text;
      setDraft(text);
    },
    flush: () => {
      const { draft: text, base, commit: save } = cur.current;
      if (text === null) return;
      cur.current.draft = null;
      setDraft(null);
      if (text !== base) save(text, base);
    },
  }).current;

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') api.flush();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      api.flush();
    };
  }, [api]);

  return { text: draft ?? value, ...api };
};
