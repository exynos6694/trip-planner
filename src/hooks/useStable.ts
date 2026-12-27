import { useCallback, useEffect, useRef } from 'react';

/** 늘 같은 함수를 돌려주되, 부르면 가장 최근 내용을 실행한다. memo로 감싼 조각에 넘겨도 그 조각을 다시 그리게 하지 않는다 */
export const useStable = <A extends unknown[], R>(fn: (...args: A) => R) => {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
};
