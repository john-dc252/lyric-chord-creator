import { createSignal } from 'solid-js';
import {
  apiCreateLibrary,
  apiDeleteCloudTemplate,
  apiDeleteLibrary,
  apiGetCloudTemplate,
  apiListLibraries,
  apiPutCloudTemplate,
  apiRenameLibrary,
  apiSyncLibrary,
  RemoteConflictError,
  type CloudLibrary,
} from './api-client';
import { currentUser, isOnline } from './auth-store';
import { dbGetAllCloudLibraries, dbReplaceCloudLibraries, LOCAL_LIBRARY_ID } from './db';
import { extractSongArtist, extractSongTitle } from './template-processor';
import {
  activeTemplateId,
  deleteTemplate,
  getSavedTemplatesList,
  getTemplateLibraryId,
  patchTemplateRecord,
  pushExternalEditorContent,
  removeTemplatesForLibrary,
  upsertCloudTemplateRecord,
  type SavedTemplate,
} from './templates-store';

export interface RemoteConflictState {
  templateId: string;
  libraryId: string;
  libraryName: string;
  templateName: string;
  remoteFileId: string;
  localContent: string;
  localUpdatedAt: number;
  remoteContent: string | null;
  remoteEtag?: string;
  remoteUpdatedAt?: number;
  loadingRemote: boolean;
  source: 'save' | 'sync';
}

export const [cloudLibraries, setCloudLibraries] = createSignal<CloudLibrary[]>([], {
  name: 'cloud_libraries_signal',
});

export const [syncingLibraryIds, setSyncingLibraryIds] = createSignal<Record<string, boolean>>(
  {},
  { name: 'syncing_library_ids_signal' },
);

export const [activeRemoteConflict, setActiveRemoteConflict] =
  createSignal<RemoteConflictState | null>(null, { name: 'active_remote_conflict_signal' });

export const [resolvingConflict, setResolvingConflict] = createSignal<boolean>(false, {
  name: 'resolving_conflict_signal',
});

export const [cloudSyncError, setCloudSyncError] = createSignal<string | null>(null, {
  name: 'cloud_sync_error_signal',
});

export const [cloudModalOpen, setCloudModalOpen] = createSignal<boolean>(false, {
  name: 'cloud_modal_open_signal',
});

export const [cloudModalInitialConnectionId, setCloudModalInitialConnectionId] = createSignal<
  string | null
>(null, { name: 'cloud_modal_initial_conn_id_signal' });

export function openCloudLibraryModal(initialConnectionId: string | null = null): void {
  setCloudModalInitialConnectionId(initialConnectionId);
  setCloudModalOpen(true);
}

export function closeCloudLibraryModal(): void {
  setCloudModalOpen(false);
  setCloudModalInitialConnectionId(null);
}

if (typeof window !== 'undefined') {
  dbGetAllCloudLibraries()
    .then((libs) => {
      if (libs.length > 0) {
        setCloudLibraries(libs);
      }
    })
    .catch((err) => console.error('Failed to load cached cloud libraries:', err));
}

export function isLibrarySyncing(libraryId: string): boolean {
  return Boolean(syncingLibraryIds()[libraryId]);
}

function setLibrarySyncing(libraryId: string, syncing: boolean): void {
  setSyncingLibraryIds((prev) => ({ ...prev, [libraryId]: syncing }));
}

export function getCloudLibraryById(libraryId: string): CloudLibrary | undefined {
  return cloudLibraries().find((l) => l.id === libraryId);
}

export async function refreshCloudLibraries(): Promise<CloudLibrary[]> {
  if (!currentUser()) {
    return cloudLibraries();
  }
  try {
    const libs = await apiListLibraries();
    setCloudLibraries(libs);
    await dbReplaceCloudLibraries(libs);
    return libs;
  } catch (err) {
    console.error('Failed to fetch cloud libraries:', err);
    return cloudLibraries();
  }
}

export async function createCloudLibrary(input: {
  storageConnectionId: string;
  name: string;
  remoteFolderId: string;
  remoteFolderPath?: string | null;
}): Promise<CloudLibrary> {
  const created = await apiCreateLibrary(input);
  const next = [...cloudLibraries(), created];
  setCloudLibraries(next);
  await dbReplaceCloudLibraries(next);
  // Immediately sync initial templates from the picked folder
  await syncCloudLibrary(created.id);
  return created;
}

export async function renameCloudLibrary(libraryId: string, newName: string): Promise<CloudLibrary> {
  const updated = await apiRenameLibrary(libraryId, newName);
  const next = cloudLibraries().map((l) => (l.id === libraryId ? updated : l));
  setCloudLibraries(next);
  await dbReplaceCloudLibraries(next);
  return updated;
}

export async function unmountCloudLibrary(libraryId: string): Promise<void> {
  await apiDeleteLibrary(libraryId);
  const next = cloudLibraries().filter((l) => l.id !== libraryId);
  setCloudLibraries(next);
  await dbReplaceCloudLibraries(next);
  removeTemplatesForLibrary(libraryId);
}

function readCurrentEditorBuffer(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem('scgt_current_template');
  } catch {
    return null;
  }
}

export async function syncCloudLibrary(libraryId: string): Promise<{
  syncedCount: number;
  conflictDetected: boolean;
}> {
  if (libraryId === LOCAL_LIBRARY_ID) {
    return { syncedCount: 0, conflictDetected: false };
  }

  setLibrarySyncing(libraryId, true);
  setCloudSyncError(null);

  try {
    const existingInLib = getSavedTemplatesList().filter(
      (t) => getTemplateLibraryId(t) === libraryId,
    );

    const knownEtags: Record<string, string> = {};
    for (const tpl of existingInLib) {
      if (tpl.remoteFileId && tpl.remoteEtag) {
        knownEtags[tpl.remoteFileId] = tpl.remoteEtag;
      }
    }

    const res = await apiSyncLibrary(libraryId, knownEtags);
    const lib = getCloudLibraryById(libraryId);
    const activeId = activeTemplateId();
    const activeEditorText = readCurrentEditorBuffer();
    let conflictDetected = false;

    const remoteIds = new Set(res.remoteFiles.map((f) => f.remoteFileId));

    for (const changed of res.changedFiles) {
      const existing = existingInLib.find((t) => t.remoteFileId === changed.meta.remoteFileId);

      if (existing) {
        const isActiveInEditor = existing.id === activeId;
        const hasUnsavedEditorEdits =
          isActiveInEditor && activeEditorText !== null && activeEditorText !== existing.content;
        const hasPendingPush = existing.syncStatus === 'pending_push';

        if (hasUnsavedEditorEdits || hasPendingPush) {
          conflictDetected = true;
          patchTemplateRecord(existing.id, { syncStatus: 'conflict' });
          setActiveRemoteConflict({
            templateId: existing.id,
            libraryId,
            libraryName: lib?.name || 'Cloud Library',
            templateName: existing.name,
            remoteFileId: changed.meta.remoteFileId,
            localContent: hasUnsavedEditorEdits && activeEditorText !== null
              ? activeEditorText
              : existing.content,
            localUpdatedAt: existing.updatedAt,
            remoteContent: changed.content,
            remoteEtag: changed.meta.etag,
            remoteUpdatedAt: changed.meta.updatedAt,
            loadingRemote: false,
            source: 'sync',
          });
          continue;
        }

        patchTemplateRecord(existing.id, {
          name: changed.meta.name,
          content: changed.content,
          remoteEtag: changed.meta.etag,
          updatedAt: changed.meta.updatedAt || Date.now(),
          syncStatus: 'synced',
        });

        if (isActiveInEditor) {
          pushExternalEditorContent(changed.content);
        }
      } else {
        const newTpl: SavedTemplate = {
          id: `cloud_${libraryId}_${changed.meta.remoteFileId}`,
          libraryId,
          name: changed.meta.name,
          content: changed.content,
          createdAt: changed.meta.updatedAt || Date.now(),
          updatedAt: changed.meta.updatedAt || Date.now(),
          title: extractSongTitle(changed.content),
          artist: extractSongArtist(changed.content),
          remoteFileId: changed.meta.remoteFileId,
          remoteEtag: changed.meta.etag,
          syncStatus: 'synced',
        };
        upsertCloudTemplateRecord(newTpl);
      }
    }

    // Remove locally cached synced files that were deleted remotely
    for (const existing of existingInLib) {
      if (
        existing.remoteFileId &&
        !remoteIds.has(existing.remoteFileId) &&
        existing.syncStatus === 'synced'
      ) {
        deleteTemplate(existing.id);
      }
    }

    // Update library lastSyncedAt
    const updatedLibs = cloudLibraries().map((l) =>
      l.id === libraryId ? { ...l, lastSyncedAt: res.syncedAt } : l,
    );
    setCloudLibraries(updatedLibs);
    await dbReplaceCloudLibraries(updatedLibs);

    return { syncedCount: res.remoteFiles.length, conflictDetected };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to sync cloud library.';
    setCloudSyncError(msg);
    throw err;
  } finally {
    setLibrarySyncing(libraryId, false);
  }
}

export async function pushCloudTemplate(
  template: SavedTemplate,
  opts?: { forceOverwrite?: boolean },
): Promise<SavedTemplate | null> {
  const libraryId = getTemplateLibraryId(template);
  if (libraryId === LOCAL_LIBRARY_ID) return template;
  if (!isOnline()) {
    patchTemplateRecord(template.id, { syncStatus: 'pending_push' });
    return null;
  }

  setLibrarySyncing(libraryId, true);
  setCloudSyncError(null);

  try {
    const meta = await apiPutCloudTemplate(libraryId, {
      remoteFileId: template.remoteFileId,
      name: template.name,
      content: template.content,
      ifMatch: opts?.forceOverwrite ? undefined : template.remoteEtag,
      forceOverwrite: Boolean(opts?.forceOverwrite),
    });

    return patchTemplateRecord(template.id, {
      remoteFileId: meta.remoteFileId,
      remoteEtag: meta.etag,
      updatedAt: meta.updatedAt || Date.now(),
      syncStatus: 'synced',
    });
  } catch (err) {
    if (err instanceof RemoteConflictError && template.remoteFileId) {
      const lib = getCloudLibraryById(libraryId);
      patchTemplateRecord(template.id, { syncStatus: 'conflict' });

      const initialConflict: RemoteConflictState = {
        templateId: template.id,
        libraryId,
        libraryName: lib?.name || 'Cloud Library',
        templateName: template.name,
        remoteFileId: template.remoteFileId,
        localContent: template.content,
        localUpdatedAt: template.updatedAt,
        remoteContent: err.remoteContent ?? null,
        remoteEtag: err.remoteEtag,
        remoteUpdatedAt: err.remoteUpdatedAt,
        loadingRemote: err.remoteContent === undefined,
        source: 'save',
      };
      setActiveRemoteConflict(initialConflict);

      // Hydrate remote content if the 412 payload did not already include it
      if (err.remoteContent === undefined) {
        apiGetCloudTemplate(libraryId, template.remoteFileId)
          .then((remoteFile) => {
            setActiveRemoteConflict((curr) =>
              curr && curr.templateId === template.id
                ? {
                    ...curr,
                    remoteContent: remoteFile.content,
                    remoteEtag: remoteFile.meta.etag,
                    remoteUpdatedAt: remoteFile.meta.updatedAt,
                    loadingRemote: false,
                  }
                : curr,
            );
          })
          .catch(() => {
            setActiveRemoteConflict((curr) =>
              curr && curr.templateId === template.id ? { ...curr, loadingRemote: false } : curr,
            );
          });
      }

      return null;
    }

    const msg = err instanceof Error ? err.message : 'Failed to upload template to cloud.';
    setCloudSyncError(msg);
    patchTemplateRecord(template.id, { syncStatus: 'pending_push' });
    return null;
  } finally {
    setLibrarySyncing(libraryId, false);
  }
}

export async function deleteCloudTemplate(template: SavedTemplate): Promise<void> {
  const libraryId = getTemplateLibraryId(template);
  deleteTemplate(template.id);
  if (libraryId !== LOCAL_LIBRARY_ID && template.remoteFileId) {
    await apiDeleteCloudTemplate(libraryId, template.remoteFileId);
  }
}

/**
 * Resolution 1: Overwrite Remote Changes — permanently replaces the cloud file with local edits.
 */
export async function resolveConflictOverwriteRemote(): Promise<SavedTemplate | null> {
  const conflict = activeRemoteConflict();
  if (!conflict) return null;

  setResolvingConflict(true);
  try {
    const current = getSavedTemplatesList().find((t) => t.id === conflict.templateId);
    if (!current) {
      setActiveRemoteConflict(null);
      return null;
    }

    const updatedLocal =
      patchTemplateRecord(current.id, {
        content: conflict.localContent,
        updatedAt: Date.now(),
        syncStatus: 'pending_push',
      }) ?? current;

    const pushed = await pushCloudTemplate(updatedLocal, { forceOverwrite: true });
    if (pushed) {
      setActiveRemoteConflict(null);
    }
    return pushed;
  } finally {
    setResolvingConflict(false);
  }
}

/**
 * Resolution 2: Load Remote Changes — permanently discards local/unsaved edits and loads cloud version.
 */
export async function resolveConflictLoadRemote(): Promise<SavedTemplate | null> {
  const conflict = activeRemoteConflict();
  if (!conflict) return null;

  setResolvingConflict(true);
  try {
    let remoteContent = conflict.remoteContent;
    let remoteEtag = conflict.remoteEtag;
    let remoteUpdatedAt = conflict.remoteUpdatedAt;

    if (remoteContent === null) {
      const fetched = await apiGetCloudTemplate(conflict.libraryId, conflict.remoteFileId);
      remoteContent = fetched.content;
      remoteEtag = fetched.meta.etag;
      remoteUpdatedAt = fetched.meta.updatedAt;
    }

    const updated = patchTemplateRecord(conflict.templateId, {
      content: remoteContent,
      remoteEtag,
      updatedAt: remoteUpdatedAt || Date.now(),
      syncStatus: 'synced',
    });

    if (activeTemplateId() === conflict.templateId) {
      pushExternalEditorContent(remoteContent);
    }

    setActiveRemoteConflict(null);
    return updated;
  } finally {
    setResolvingConflict(false);
  }
}

export function dismissRemoteConflict(): void {
  setActiveRemoteConflict(null);
}
