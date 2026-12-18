function resolveApiBaseUrl(): string {
  if (import.meta.env.DEV) {
    return '/api';
  }

  const trimmed = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '')
    .trim()
    .replace(/\/$/, '');

  if (!trimmed) {
    console.warn(
      '[api] VITE_API_BASE_URL is not set for this production build; falling back to /api.',
    );
    return '/api';
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  return `https://${trimmed.replace(/^\/+/, '')}`;
}

export const API_BASE_URL = resolveApiBaseUrl();

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface ConfiguredProviders {
  google: boolean;
  microsoft: boolean;
}

export interface LinkedIdentity {
  provider: 'google' | 'microsoft';
  email: string;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthUser | null;
  linkedIdentities?: LinkedIdentity[];
  providers: ConfiguredProviders;
}

export type CloudProvider = 'google_drive' | 'onedrive';

export interface StorageConnection {
  id: string;
  provider: CloudProvider;
  accountEmail: string;
  scopes: string;
  createdAt: number;
}

export interface CloudLibrary {
  id: string;
  storageConnectionId: string;
  provider: CloudProvider;
  accountEmail: string;
  name: string;
  remoteFolderId: string;
  remoteFolderPath?: string | null;
  lastSyncedAt?: number | null;
  createdAt: number;
}

export interface RemoteFolder {
  id: string;
  name: string;
  path?: string | null;
}

export interface RemoteTemplateMeta {
  remoteFileId: string;
  name: string;
  filename: string;
  etag: string;
  updatedAt: number;
}

export interface RemoteTemplateFile {
  meta: RemoteTemplateMeta;
  content: string;
}

export interface SyncLibraryResponse {
  syncedAt: number;
  remoteFiles: RemoteTemplateMeta[];
  changedFiles: RemoteTemplateFile[];
}

export interface GooglePickerTokenResponse {
  accessToken: string;
  clientId: string;
  apiKey: string;
  appId: string;
}

export class RemoteConflictError extends Error {
  readonly remoteEtag?: string;
  readonly remoteUpdatedAt?: number;
  readonly remoteContent?: string;

  constructor(
    message: string,
    opts?: { remoteEtag?: string; remoteUpdatedAt?: number; remoteContent?: string },
  ) {
    super(message);
    this.name = 'RemoteConflictError';
    this.remoteEtag = opts?.remoteEtag;
    this.remoteUpdatedAt = opts?.remoteUpdatedAt;
    this.remoteContent = opts?.remoteContent;
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });

  if (!res.ok) {
    let payload: Record<string, unknown> = {};
    try {
      payload = (await res.json()) as Record<string, unknown>;
    } catch {
      // ignore non-JSON error body
    }

    const message =
      typeof payload.error === 'string' ? payload.error : `Request failed (${res.status})`;

    if ((res.status === 412 && !path.startsWith('/public/')) || payload.code === 'REMOTE_CONFLICT') {
      throw new RemoteConflictError(message, {
        remoteEtag: typeof payload.remoteEtag === 'string' ? payload.remoteEtag : undefined,
        remoteUpdatedAt:
          typeof payload.remoteUpdatedAt === 'number' ? payload.remoteUpdatedAt : undefined,
        remoteContent:
          typeof payload.remoteContent === 'string' ? payload.remoteContent : undefined,
      });
    }

    throw new ApiError(
      message,
      res.status,
      typeof payload.code === 'string' ? payload.code : undefined,
    );
  }

  return (await res.json()) as T;
}

export function getOidcLoginUrl(provider: 'google' | 'microsoft', returnTo?: string): string {
  const params = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
  return `${API_BASE_URL}/auth/oidc/${provider}/login${params}`;
}

export function getOidcLinkUrl(provider: 'google' | 'microsoft', returnTo?: string): string {
  const qs = new URLSearchParams({ mode: 'link' });
  if (returnTo) qs.set('returnTo', returnTo);
  return `${API_BASE_URL}/auth/oidc/${provider}/login?${qs.toString()}`;
}

export function apiUnlinkIdentity(provider: 'google' | 'microsoft'): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/auth/identities/${encodeURIComponent(provider)}`, {
    method: 'DELETE',
  });
}

export function getStorageConnectUrl(provider: CloudProvider, returnTo?: string): string {
  const params = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
  return `${API_BASE_URL}/storage/${provider}/connect${params}`;
}

export function apiGetMe(): Promise<AuthMeResponse> {
  return apiFetch<AuthMeResponse>('/auth/me');
}

export function apiLogout(): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' });
}

export function apiListStorageConnections(): Promise<StorageConnection[]> {
  return apiFetch<StorageConnection[]>('/storage/connections');
}

export function apiDeleteStorageConnection(id: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/storage/connections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function apiGetGooglePickerToken(
  connectionId: string,
): Promise<GooglePickerTokenResponse> {
  return apiFetch<GooglePickerTokenResponse>(
    `/storage/google_drive/${encodeURIComponent(connectionId)}/picker-token`,
    { method: 'POST' },
  );
}

export function apiListRemoteFolders(
  connectionId: string,
  parentId?: string,
): Promise<RemoteFolder[]> {
  const qs = parentId ? `?parentId=${encodeURIComponent(parentId)}` : '';
  return apiFetch<RemoteFolder[]>(
    `/storage/connections/${encodeURIComponent(connectionId)}/folders${qs}`,
  );
}

export function apiListLibraries(): Promise<CloudLibrary[]> {
  return apiFetch<CloudLibrary[]>('/libraries');
}

export function apiCreateLibrary(input: {
  storageConnectionId: string;
  name: string;
  remoteFolderId: string;
  remoteFolderPath?: string | null;
}): Promise<CloudLibrary> {
  return apiFetch<CloudLibrary>('/libraries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function apiRenameLibrary(id: string, name: string): Promise<CloudLibrary> {
  return apiFetch<CloudLibrary>(`/libraries/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export function apiDeleteLibrary(id: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/libraries/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function apiSyncLibrary(
  id: string,
  knownEtags: Record<string, string>,
): Promise<SyncLibraryResponse> {
  return apiFetch<SyncLibraryResponse>(`/libraries/${encodeURIComponent(id)}/sync`, {
    method: 'POST',
    body: JSON.stringify({ knownEtags }),
  });
}

export function apiPutCloudTemplate(
  libraryId: string,
  input: {
    remoteFileId?: string;
    name: string;
    content: string;
    ifMatch?: string;
    forceOverwrite?: boolean;
  },
): Promise<RemoteTemplateMeta> {
  return apiFetch<RemoteTemplateMeta>(`/libraries/${encodeURIComponent(libraryId)}/templates`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function apiGetCloudTemplate(
  libraryId: string,
  remoteFileId: string,
): Promise<RemoteTemplateFile> {
  return apiFetch<RemoteTemplateFile>(
    `/libraries/${encodeURIComponent(libraryId)}/templates/${encodeURIComponent(remoteFileId)}`,
  );
}

export function apiDeleteCloudTemplate(
  libraryId: string,
  remoteFileId: string,
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/libraries/${encodeURIComponent(libraryId)}/templates/${encodeURIComponent(remoteFileId)}`,
    { method: 'DELETE' },
  );
}
