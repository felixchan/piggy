import { useCallback, useEffect, useRef } from "react";

/** A callback that runs once its calls have paused for `ms`. */
export const useDebounced = <A extends unknown[]>(fn: (...args: A) => void, ms: number) => {
  const latest = useRef(fn);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(
    (...args: A) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => latest.current(...args), ms);
    },
    [ms],
  );
};
