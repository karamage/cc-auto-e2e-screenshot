import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isActive, type Run } from "../shared/types.ts";
import { api } from "./api.ts";

export interface Loaded<T> {
  data: T | null;
  error: Error | null;
  reload: () => void;
}

/**
 * データを読み、interval が数値ならその間隔で読み直す。key が変わったら最初から読む。
 * 読み直しに失敗しても、前のデータは出したままにする
 */
export function useLoad<T>(
  key: string,
  load: () => Promise<T>,
  interval: (data: T | null) => number | null,
): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: Error | null }>({
    key,
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);
  // 描画のたびに作り直される関数で、読み直しを起こさない
  const latest = useRef({ load, interval });
  latest.current = { load, interval };

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async (): Promise<void> => {
      let data: T | null = null;
      try {
        data = await latest.current.load();
        if (alive) setState({ key, data, error: null });
      } catch (error) {
        if (!alive) return;
        setState((s) => ({ key, data: s.key === key ? s.data : null, error: error as Error }));
      }
      if (!alive) return;
      const wait = latest.current.interval(data);
      if (wait !== null) timer = setTimeout(() => void run(), wait);
    };
    void run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // key が変わった直後の描画で、前の key のデータを出さない
  const current = state.key === key ? state : { data: null, error: null };
  return { data: current.data, error: current.error, reload };
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
  );
}

/** ボタンから始める処理。動いている間は busy になり、失敗は error に入る */
export function useAction(): {
  busy: boolean;
  error: Error | null;
  run: (work: () => Promise<unknown>) => Promise<boolean>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(cause as Error);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run };
}

/** ジョブ 1 件。動いている間は 1 秒ごとに読み直す */
export function useRun(id: string | null): Loaded<Run | null> {
  return useLoad(
    `run:${id}`,
    () => (id === null ? Promise.resolve(null) : api.run(id)),
    (run) => (run !== null && isActive(run.status) ? 1000 : null),
  );
}
