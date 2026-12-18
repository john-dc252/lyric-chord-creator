import { DEFAULT_TEMPLATE, extractSongArtist, extractSongTitle } from './template-processor';
import type { CloudLibrary } from './api-client';

export const LOCAL_LIBRARY_ID = 'local';

export type SyncStatus = 'local_only' | 'synced' | 'pending_push' | 'conflict';

export interface SavedTemplate {
  publicSource?: { id: string; revision: number; name: string; username: string };
  id: string;
  libraryId?: string;
  name: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  artist?: string;
  remoteFileId?: string;
  remoteEtag?: string;
  syncStatus?: SyncStatus;
}

const DB_NAME = 'LyricChordCreatorDB';
const DB_VERSION = 2;
const STORE_NAME = 'templates';
const CLOUD_LIBRARIES_STORE = 'cloud_libraries';
const LEGACY_STORAGE_KEY = 'scgt_saved_templates';

export const SEED_DEFAULT_TEMPLATE: SavedTemplate = {
  id: 'default-sample',
  libraryId: LOCAL_LIBRARY_ID,
  name: 'Sample Song Guide',
  content: DEFAULT_TEMPLATE,
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
  title: extractSongTitle(DEFAULT_TEMPLATE),
  artist: extractSongArtist(DEFAULT_TEMPLATE),
  syncStatus: 'local_only',
};

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window && window.indexedDB !== null;
}

export function normalizeTemplateRecord(tpl: SavedTemplate): SavedTemplate {
  const libraryId = tpl.libraryId || LOCAL_LIBRARY_ID;
  return {
    ...tpl,
    libraryId,
    syncStatus: tpl.syncStatus ?? (libraryId === LOCAL_LIBRARY_ID ? 'local_only' : 'synced'),
  };
}

export function openDatabase(): Promise<IDBDatabase> {
  if (!isIndexedDBAvailable()) {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }

  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction;

      let store: IDBObjectStore;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_library_name', ['libraryId', 'name'], { unique: true });
        store.createIndex('by_library', 'libraryId', { unique: false });
        store.createIndex('by_updatedAt', 'updatedAt', { unique: false });
      } else if (tx) {
        store = tx.objectStore(STORE_NAME);
        if (store.indexNames.contains('by_name')) {
          store.deleteIndex('by_name');
        }
        if (!store.indexNames.contains('by_library_name')) {
          store.createIndex('by_library_name', ['libraryId', 'name'], { unique: true });
        }
        if (!store.indexNames.contains('by_library')) {
          store.createIndex('by_library', 'libraryId', { unique: false });
        }

        // Backfill libraryId = 'local' on v1 records
        if (event.oldVersion < 2) {
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor) {
              const val = cursor.value as SavedTemplate;
              if (!val.libraryId) {
                cursor.update(normalizeTemplateRecord(val));
              }
              cursor.continue();
            }
          };
        }
      }

      if (!db.objectStoreNames.contains(CLOUD_LIBRARIES_STORE)) {
        db.createObjectStore(CLOUD_LIBRARIES_STORE, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };

    request.onblocked = () => {
      console.warn('Database open blocked');
    };
  });

  return dbPromise;
}

/**
 * Retrieves all saved templates (local and cached cloud) from IndexedDB.
 * Seeds with default template or migrates localStorage if no local templates exist.
 */
export async function dbGetAllTemplates(): Promise<SavedTemplate[]> {
  if (!isIndexedDBAvailable()) {
    return [SEED_DEFAULT_TEMPLATE];
  }

  try {
    const db = await openDatabase();
    const rawList = await new Promise<SavedTemplate[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();

      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });

    const list = rawList.map(normalizeTemplateRecord);

    if (list.length === 0) {
      let migrated: SavedTemplate[] = [];
      try {
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          const parsed = JSON.parse(legacy);
          if (Array.isArray(parsed) && parsed.length > 0) {
            migrated = parsed.map(normalizeTemplateRecord);
          }
        }
      } catch (e) {
        console.error('Failed to read legacy templates:', e);
      }

      if (migrated.length > 0) {
        for (const tpl of migrated) {
          await dbPutTemplate(tpl);
        }
        try {
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch {}
        return migrated;
      }

      await dbPutTemplate(SEED_DEFAULT_TEMPLATE);
      return [SEED_DEFAULT_TEMPLATE];
    }

    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (e) {
    console.error('Failed to get templates from IndexedDB:', e);
    return [SEED_DEFAULT_TEMPLATE];
  }
}

export async function dbPutTemplate(template: SavedTemplate): Promise<void> {
  if (!isIndexedDBAvailable()) return;

  const normalized = normalizeTemplateRecord(template);
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(normalized);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function dbDeleteTemplate(id: string): Promise<void> {
  if (!isIndexedDBAvailable()) return;

  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function dbResetToSeed(): Promise<SavedTemplate[]> {
  if (!isIndexedDBAvailable()) return [SEED_DEFAULT_TEMPLATE];

  const db = await openDatabase();
  const all = await dbGetAllTemplates();
  const localIds = all
    .filter((t) => (t.libraryId || LOCAL_LIBRARY_ID) === LOCAL_LIBRARY_ID)
    .map((t) => t.id);

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of localIds) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  await dbPutTemplate(SEED_DEFAULT_TEMPLATE);
  const remainingCloud = all.filter((t) => (t.libraryId || LOCAL_LIBRARY_ID) !== LOCAL_LIBRARY_ID);
  return [SEED_DEFAULT_TEMPLATE, ...remainingCloud];
}

export async function dbGetAllCloudLibraries(): Promise<CloudLibrary[]> {
  if (!isIndexedDBAvailable()) return [];
  try {
    const db = await openDatabase();
    return await new Promise<CloudLibrary[]>((resolve, reject) => {
      const tx = db.transaction(CLOUD_LIBRARIES_STORE, 'readonly');
      const store = tx.objectStore(CLOUD_LIBRARIES_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.error('Failed to read cloud libraries from IndexedDB:', e);
    return [];
  }
}

export async function dbReplaceCloudLibraries(libraries: CloudLibrary[]): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CLOUD_LIBRARIES_STORE, 'readwrite');
    const store = tx.objectStore(CLOUD_LIBRARIES_STORE);
    store.clear();
    for (const lib of libraries) {
      store.put(lib);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
