'use client';

import {useCallback, useEffect, useRef, useState} from 'react';

export async function lodgingJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {cache: 'no-store', credentials: 'same-origin', ...init});
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const error = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : '';
    throw Error(error || 'Não foi possível confirmar a operação. Tente novamente.');
  }
  return body as T;
}

export function useLodgingQuery<T>(url: string | null, snapshot?: unknown) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{url: string; revision: number; snapshot?: unknown; data?: T; error?: string}>();
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!url) return;
    const request = new AbortController();
    lodgingJson<T>(url, {signal: request.signal}).then(
      data => {if (!request.signal.aborted) setResult({url, revision, snapshot, data});},
      error => {if (!request.signal.aborted) setResult({url, revision, snapshot, error: error.message});},
    );
    return () => request.abort();
  }, [url, revision, snapshot]);
  const current = result?.url === url ? result : undefined;
  return {data: current?.data, error: current?.error,
    loading: !!url && (current?.revision !== revision || current?.snapshot !== snapshot), refresh};
}

export function useLodgingWrite(endpoint: string, onSaved: () => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const last = useRef<{payload: string; id: string} | undefined>(undefined);
  const busy = useRef(false);

  async function save(input: Record<string, unknown>) {
    if (busy.current) return false;
    const payload = JSON.stringify(input);
    if (last.current?.payload !== payload) last.current = {payload, id: crypto.randomUUID()};
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await lodgingJson(endpoint, {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...input, confirmed: true, request_id: last.current.id})});
      last.current = undefined;
      onSaved();
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Não foi possível confirmar a alteração.');
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return {save, pending, error};
}
