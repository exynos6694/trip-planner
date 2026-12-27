import { useEffect, useRef } from 'react';
import { openLayer } from '../lib/backstack';

/** 열려 있는 동안 뒤로가기를 누르면 화면을 나가지 않고 close를 부른다 */
export const useBackClose = (open: boolean, close: () => void) => {
  const ref = useRef(close);
  useEffect(() => {
    ref.current = close;
  });
  useEffect(() => (open ? openLayer(() => ref.current()) : undefined), [open]);
};
