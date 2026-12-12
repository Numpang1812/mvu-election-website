import { useCallback, useEffect, useRef, useState } from 'react';

async function apiRequest(url, options = {}) {
  const { headers: customHeaders, ...restOptions } = options;
  const res = await fetch(url, {
    ...restOptions,
    headers: {
      'Content-Type': 'application/json',
      ...(customHeaders || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'SERVER_ERROR');
    err.code = data.error || 'SERVER_ERROR';
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export function fetchElection() {
  return apiRequest('/api/election');
}

export function verifyVotingCode(code) {
  return apiRequest('/api/verify-code', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function submitVote(code, candidateOrSelections) {
  const payload =
    candidateOrSelections && typeof candidateOrSelections === 'object'
      ? { code, selections: candidateOrSelections }
      : { code, candidateId: candidateOrSelections };
  return apiRequest('/api/vote', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchResults(round) {
  const query = round ? `?round=${round}` : '';
  return apiRequest(`/api/results${query}`, { cache: 'no-store' });
}

// Admin helpers
export function verifyAdminPasscode(passcode) {
  return apiRequest('/api/admin/verify', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export function adminRequest(path, passcode, options = {}) {
  return apiRequest(`/api/admin${path}`, {
    ...options,
    headers: {
      'x-admin-passcode': passcode,
      ...(options.headers || {}),
    },
  });
}

export const RESULTS_POLL_INTERVAL_MS = 10000;

// Real-time live results hook: auto-fetches every 10s (+ SSE push on persistent Node hosts)
export function useLiveResults({
  round = null,
  paused = false,
  intervalMs = RESULTS_POLL_INTERVAL_MS,
} = {}) {
  const intervalSecs = Math.max(1, Math.round(intervalMs / 1000));
  const [data, setData] = useState(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [secondsToNext, setSecondsToNext] = useState(intervalSecs);
  const pausedRef = useRef(paused);
  const prevPausedRef = useRef(paused);
  const mountedRef = useRef(true);
  const remainingRef = useRef(intervalSecs);
  pausedRef.current = paused;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const pullLatest = useCallback(async () => {
    if (!mountedRef.current) return null;
    setIsRefreshing(true);
    try {
      const res = await fetchResults(round);
      if (!mountedRef.current) return null;
      remainingRef.current = intervalSecs;
      setData(res);
      setConnected(true);
      setError(null);
      setSecondsToNext(intervalSecs);
      return res;
    } catch (err) {
      if (!mountedRef.current) return null;
      remainingRef.current = intervalSecs;
      setConnected(false);
      setError(err.message);
      setSecondsToNext(intervalSecs);
      return null;
    } finally {
      if (mountedRef.current) {
        setIsRefreshing(false);
      }
    }
  }, [round, intervalSecs]);

  useEffect(() => {
    let active = true;
    let es = null;
    const query = round ? `?round=${round}` : '';
    remainingRef.current = intervalSecs;
    setSecondsToNext(intervalSecs);

    fetchResults(round)
      .then((res) => {
        if (!active || !mountedRef.current) return;
        remainingRef.current = intervalSecs;
        setData(res);
        setConnected(true);
        setError(null);
        setSecondsToNext(intervalSecs);

        if (res.serverless) return;

        es = new EventSource(`/api/results/stream${query}`);
        es.onopen = () => {
          if (active && mountedRef.current) setConnected(true);
        };
        es.addEventListener('results', (event) => {
          if (!active || !mountedRef.current || pausedRef.current) return;
          try {
            const parsed = JSON.parse(event.data);
            remainingRef.current = intervalSecs;
            setData(parsed);
            setError(null);
            setSecondsToNext(intervalSecs);
          } catch {
            // ignore parse errors
          }
        });
        es.onerror = () => {
          if (active && mountedRef.current) setConnected(false);
        };
      })
      .catch((err) => {
        if (!active || !mountedRef.current) return;
        setError(err.message);
        setConnected(false);
      });

    // 1-second tick drives countdown and triggers 10s auto-fetch outside state updaters
    const tick = setInterval(() => {
      if (!active || pausedRef.current) return;
      if (remainingRef.current <= 1) {
        remainingRef.current = intervalSecs;
        setSecondsToNext(intervalSecs);
        pullLatest();
      } else {
        remainingRef.current -= 1;
        setSecondsToNext(remainingRef.current);
      }
    }, 1000);

    return () => {
      active = false;
      es?.close();
      clearInterval(tick);
    };
  }, [round, intervalSecs, pullLatest]);

  // Immediately fetch fresh results when user resumes from pause
  useEffect(() => {
    if (prevPausedRef.current && !paused) {
      pullLatest();
    }
    prevPausedRef.current = paused;
  }, [paused, pullLatest]);

  return { data, connected, error, isRefreshing, secondsToNext, refreshNow: pullLatest };
}
