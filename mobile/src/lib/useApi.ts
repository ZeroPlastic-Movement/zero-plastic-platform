import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { api, ApiError } from './api';

type State<T> = { key: string | null; data: T | null; error: ApiError | null; loading: boolean; refreshing: boolean };

/** Loads an API path, reloads when the screen comes back into view, and offers pull-to-refresh. */
export function useApi<T>(path: string | null, query?: Record<string, unknown>) {
  const key = path ? `${path}?${JSON.stringify(query ?? {})}` : null;
  const [state, setState] = useState<State<T>>({ key, data: null, error: null, loading: !!path, refreshing: false });

  // A new path or query starts over (state is keyed so stale answers are dropped).
  if (state.key !== key) setState({ key, data: null, error: null, loading: !!path, refreshing: false });

  const load = useCallback(
    async (mode: 'refresh' | 'silent' = 'silent') => {
      if (!path) return;
      if (mode === 'refresh') setState((s) => (s.key === key ? { ...s, refreshing: true } : s));
      try {
        const result = await api<T>(path, { query });
        setState((s) => (s.key === key ? { ...s, data: result, error: null, loading: false, refreshing: false } : s));
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
        setState((s) => (s.key === key ? { ...s, error: err, loading: false, refreshing: false } : s));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  // Runs on mount, when the path or query changes, and each time the screen comes back into view.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const setData = useCallback((fn: (d: T | null) => T | null) => setState((s) => ({ ...s, data: fn(s.data) })), []);

  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    refreshing: state.refreshing,
    reload: () => load(),
    refresh: () => load('refresh'),
    setData,
  };
}
