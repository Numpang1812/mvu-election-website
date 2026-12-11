import { useEffect, useRef, useState } from 'react';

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

export function submitVote(code, candidateId) {
  return apiRequest('/api/vote', {
    method: 'POST',
    body: JSON.stringify({ code, candidateId }),
  });
}

export function fetchResults(round) {
  const query = round ? `?round=${round}` : '';
  return apiRequest(`/api/results${query}`);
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

// Real-time live results hook: uses SSE on persistent Node hosts, 3s polling on Vercel serverless
export function useLiveResults({ round = null, paused = false } = {}) {
  const [data, setData] = useState(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let active = true;
    let es = null;
    let poll = null;
    const query = round ? `?round=${round}` : '';

    const startPolling = (intervalMs) => {
      poll = setInterval(() => {
        if (!active || pausedRef.current) return;
        if (es && es.readyState === EventSource.OPEN) return;
        fetchResults(round)
          .then((res) => {
            if (active) {
              setData(res);
              setConnected(true);
              setError(null);
            }
          })
          .catch((err) => {
            if (active) {
              setConnected(false);
              setError(err.message);
            }
          });
      }, intervalMs);
    };

    fetchResults(round)
      .then((res) => {
        if (!active) return;
        setData(res);
        setConnected(true);
        setError(null);

        if (res.serverless) {
          startPolling(3000);
          return;
        }

        es = new EventSource(`/api/results/stream${query}`);
        es.onopen = () => {
          if (active) setConnected(true);
        };
        es.addEventListener('results', (event) => {
          if (!active || pausedRef.current) return;
          try {
            const parsed = JSON.parse(event.data);
            setData(parsed);
            setError(null);
          } catch {
            // ignore parse errors
          }
        });
        es.onerror = () => {
          if (active) setConnected(false);
        };
        startPolling(6000);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message);
        setConnected(false);
        startPolling(4000);
      });

    return () => {
      active = false;
      es?.close();
      if (poll) clearInterval(poll);
    };
  }, [round]);

  const refreshNow = async () => {
    const res = await fetchResults(round);
    setData(res);
    return res;
  };

  return { data, connected, error, refreshNow };
}
