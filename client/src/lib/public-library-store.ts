import { createEffect, createSignal } from 'solid-js';
import { apiFetch, ApiError } from './api-client';
import type { SavedTemplate } from './db';

export const publicEnabled = import.meta.env.VITE_PUBLIC_LIBRARY_ENABLED !== 'false';
export interface Contributor {
  username: string | null;
  changesRemaining: number;
  nextEligibleAt: string | null;
}
export interface Summary {
  id: string;
  name: string;
  description: string;
  username: string;
  contributorId: string;
  songs: { title: string; artist?: string }[];
  canManage: boolean;
}
export interface Publication extends Summary {
  content: string;
  revision: number;
  parentId: string | null;
  source: { name: string; username: string; revision: number; contributorId: string } | null;
}
export interface Catalog {
  items: Summary[];
  page: number;
  pageSize: number;
  total: number;
  username: string | null;
}
export type Source = SavedTemplate['publicSource'];
export function publicApi<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000);
  return apiFetch<T>('/public/' + path, {
    method,
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
}
export function usePublicRead<T>(path: () => string) {
  const [attempt, retry] = createSignal(0, { name: 'public_retry' });
  const [data, setData] = createSignal<T | null>(null, { name: 'public_result' });
  const [error, setError] = createSignal<number | null>(null, { name: 'public_error' });
  createEffect(
    () => ({ path: path(), attempt: attempt() }),
    ({ path }) => {
      const controller = new AbortController();
      setData(null);
      setError(null);
      publicApi<T>(path, 'GET', undefined, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) setData(() => value);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e instanceof ApiError ? e.status : 503);
        });
      return () => controller.abort();
    },
    { name: 'public_request' },
  );
  return { data, error, retry: () => retry((v) => v + 1) };
}
export const publicLink = (id: string) => '#/public/templates/' + encodeURIComponent(id);
export const contributorLink = (id: string) => '#/public?contributorId=' + encodeURIComponent(id);
