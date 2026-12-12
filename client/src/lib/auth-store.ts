import { createMemo, createSignal } from 'solid-js';
import {
  apiDeleteStorageConnection,
  apiGetMe,
  apiListStorageConnections,
  apiLogout,
  apiUnlinkIdentity,
  type AuthUser,
  type ConfiguredProviders,
  type LinkedIdentity,
  type StorageConnection,
} from './api-client';

export const [currentUser, setCurrentUser] = createSignal<AuthUser | null>(null, {
  name: 'auth_current_user',
});

export const [configuredProviders, setConfiguredProviders] = createSignal<ConfiguredProviders>(
  { google: true, microsoft: true },
  { name: 'auth_configured_providers' },
);

export const [authLoading, setAuthLoading] = createSignal<boolean>(false, {
  name: 'auth_loading',
});

export const [isOnline, setIsOnline] = createSignal<boolean>(
  typeof navigator !== 'undefined' ? navigator.onLine : true,
  { name: 'network_is_online' },
);

export const [backendAvailable, setBackendAvailable] = createSignal<boolean>(true, {
  name: 'auth_backend_available',
});

export const isCloudAvailable = createMemo(() => isOnline() && backendAvailable(), {
  name: 'cloud_is_available',
});

export const [storageConnections, setStorageConnections] = createSignal<StorageConnection[]>([], {
  name: 'storage_connections',
});

export const [linkedIdentities, setLinkedIdentities] = createSignal<LinkedIdentity[]>([], {
  name: 'auth_linked_identities',
});

export async function refreshAuth(): Promise<AuthUser | null> {
  if (typeof window === 'undefined') return null;
  if (!isOnline()) {
    return currentUser();
  }
  setAuthLoading(true);
  try {
    const me = await apiGetMe();
    setBackendAvailable(true);
    setConfiguredProviders(me.providers);
    setCurrentUser(me.authenticated ? me.user : null);
    setLinkedIdentities(me.authenticated ? (me.linkedIdentities ?? []) : []);
    if (me.authenticated && me.user) {
      await refreshStorageConnections();
      return me.user;
    }
    setStorageConnections([]);
    return null;
  } catch (err) {
    // Graceful offline / static-only fallback: Local Library continues working normally
    console.warn('[auth] Failed to reach sync server:', err);
    setBackendAvailable(false);
    return currentUser();
  } finally {
    setAuthLoading(false);
  }
}

export async function refreshStorageConnections(): Promise<StorageConnection[]> {
  if (!currentUser()) {
    setStorageConnections([]);
    return [];
  }
  try {
    const list = await apiListStorageConnections();
    setStorageConnections(list);
    return list;
  } catch {
    return storageConnections();
  }
}

export async function disconnectStorageConnection(id: string): Promise<void> {
  await apiDeleteStorageConnection(id);
  setStorageConnections((prev) => prev.filter((c) => c.id !== id));
}

export async function unlinkIdentity(provider: 'google' | 'microsoft'): Promise<void> {
  await apiUnlinkIdentity(provider);
  setLinkedIdentities((prev) => prev.filter((id) => id.provider !== provider));
}

export async function signOut(): Promise<void> {
  try {
    await apiLogout();
  } catch {
    // ignore offline logout failure
  }
  setCurrentUser(null);
  setLinkedIdentities([]);
  setStorageConnections([]);
}
