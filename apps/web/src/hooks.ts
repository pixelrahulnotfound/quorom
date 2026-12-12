import { useCallback, useEffect, useRef, useState } from 'react';

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

export function useApi<T>(
  loader: () => Promise<T>,
  deps: ReadonlyArray<unknown>,
): ApiState<T> & { reload: () => void } {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<ApiState<T>>({ data: null, error: null, loading: true });

  const reload = useCallback(() => {
    setNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: null }));
    loaderRef
      .current()
      .then((data) => {
        if (active) setState({ data, error: null, loading: false });
      })
      .catch((error: unknown) => {
        if (active) {
          setState((current) => ({ ...current, error: errorMessage(error), loading: false }));
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { ...state, reload };
}

export interface Notice {
  tone: 'ok' | 'error' | 'info';
  text: string;
}

export function useNotice(timeout = 4000) {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice) return;
    const handle = window.setTimeout(() => setNotice(null), timeout);
    return () => window.clearTimeout(handle);
  }, [notice, timeout]);

  return { notice, setNotice, clear: () => setNotice(null) };
}
