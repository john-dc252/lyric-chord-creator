import { createEffect, createSignal, For, Show } from 'solid-js';
import {
  apiGetGooglePickerToken,
  apiListRemoteFolders,
  getStorageConnectUrl,
  type CloudLibrary,
  type CloudProvider,
  type RemoteFolder,
  type StorageConnection,
} from '../lib/api-client';
import { isCloudAvailable, storageConnections } from '../lib/auth-store';
import { createCloudLibrary } from '../lib/cloud-libraries-store';
import { pickGoogleDriveFolder } from '../lib/google-picker';

interface CloudLibraryModalProps {
  initialConnectionId?: string | null;
  onCreated?: (library: CloudLibrary) => void;
  onClose: () => void;
}

export default function CloudLibraryModal(props: CloudLibraryModalProps) {
  const [selectedConnection, setSelectedConnection] = createSignal<StorageConnection | null>(
    () => {
      const list = storageConnections();
      if (props.initialConnectionId) {
        const matched = list.find((c) => c.id === props.initialConnectionId);
        if (matched) return matched;
      }
      return list[0] ?? null;
    },
    { name: 'cloud_modal_selected_conn' },
  );
  const [selectedFolder, setSelectedFolder] = createSignal<RemoteFolder | null>(null, {
    name: 'cloud_modal_selected_folder',
  });
  const [libraryName, setLibraryName] = createSignal('', { name: 'cloud_modal_library_name' });
  const [folders, setFolders] = createSignal<RemoteFolder[]>([], { name: 'cloud_modal_folders' });
  const [folderStack, setFolderStack] = createSignal<RemoteFolder[]>([], {
    name: 'cloud_modal_folder_stack',
  });
  const [loadingFolders, setLoadingFolders] = createSignal(false, {
    name: 'cloud_modal_loading_folders',
  });
  const [submitting, setSubmitting] = createSignal(false, { name: 'cloud_modal_submitting' });
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null, {
    name: 'cloud_modal_error',
  });

  const handleConnectProvider = (provider: CloudProvider) => {
    window.location.href = getStorageConnectUrl(provider, '#/gallery');
  };

  const handleOpenGooglePicker = async (conn: StorageConnection) => {
    setErrorMessage(null);
    setLoadingFolders(true);
    try {
      const pickerToken = await apiGetGooglePickerToken(conn.id);
      const picked = await pickGoogleDriveFolder(pickerToken);
      if (picked) {
        setSelectedFolder({ id: picked.id, name: picked.name, path: picked.name });
        if (!libraryName().trim()) {
          setLibraryName(picked.name);
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to open Google Drive Picker.');
    } finally {
      setLoadingFolders(false);
    }
  };

  const loadOneDriveFolders = async (conn: StorageConnection, parentId?: string) => {
    setErrorMessage(null);
    setLoadingFolders(true);
    try {
      const list = await apiListRemoteFolders(conn.id, parentId);
      setFolders(list);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load OneDrive folders.');
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleSelectConnection = (conn: StorageConnection) => {
    setSelectedConnection(conn);
    setSelectedFolder(null);
    setFolderStack([]);
    setFolders([]);
  };

  createEffect(
    () => selectedConnection(),
    (conn) => {
      if (conn?.provider === 'onedrive') {
        void loadOneDriveFolders(conn);
      }
    },
  );

  const handleEnterFolder = (folder: RemoteFolder) => {
    const conn = selectedConnection();
    if (!conn) return;
    setFolderStack((prev) => [...prev, folder]);
    void loadOneDriveFolders(conn, folder.id);
  };

  const handleNavigateUp = () => {
    const conn = selectedConnection();
    if (!conn) return;
    const nextStack = folderStack().slice(0, -1);
    setFolderStack(nextStack);
    const parent = nextStack[nextStack.length - 1];
    void loadOneDriveFolders(conn, parent?.id);
  };

  const handleCreate = async (e?: Event) => {
    e?.preventDefault();
    const conn = selectedConnection();
    const folder = selectedFolder();
    const trimmed = libraryName().trim();
    if (!conn || !folder || !trimmed) return;

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await createCloudLibrary({
        storageConnectionId: conn.id,
        name: trimmed,
        remoteFolderId: folder.id,
        remoteFolderPath: folder.path ?? folder.name,
      });
      props.onCreated?.(created);
      props.onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create cloud library.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div
        class="w-full max-w-lg bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-lib-modal-title"
      >
        {/* Header */}
        <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-sky-100 dark:bg-sky-950/80 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <span class="i-lucide-folder-plus w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="cloud-lib-modal-title" class="font-bold text-sm text-slate-900 dark:text-white">
                Add Cloud Library
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                Mount a Google Drive or OneDrive directory for .lcct.txt templates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => props.onClose()}
            class="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <span class="i-lucide-x w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleCreate} class="p-5 space-y-4">
          {/* Step 1: Connect or Choose Account */}
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700 dark:text-slate-300">
                1. Cloud Storage Account
              </span>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!isCloudAvailable()}
                  onClick={() => handleConnectProvider('google_drive')}
                  class="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 transition-colors"
                >
                  + Google Drive
                </button>
                <button
                  type="button"
                  disabled={!isCloudAvailable()}
                  onClick={() => handleConnectProvider('onedrive')}
                  class="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 transition-colors"
                >
                  + OneDrive
                </button>
              </div>
            </div>

            <Show
              when={storageConnections().length > 0}
              fallback={
                <div class="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400 text-center">
                  No cloud storage accounts connected yet. Connect Google Drive or OneDrive above.
                </div>
              }
            >
              <div class="grid grid-cols-1 gap-1.5">
                <For each={storageConnections()}>
                  {(conn) => (
                    <button
                      type="button"
                      onClick={() => handleSelectConnection(conn)}
                      class={[
                        'flex items-center justify-between px-3 py-2 rounded-lg border text-left text-xs transition-colors',
                        selectedConnection()?.id === conn.id
                          ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-100'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300',
                      ]}
                    >
                      <span class="font-semibold truncate">{conn.accountEmail}</span>
                      <span class="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                        {conn.provider === 'google_drive' ? 'Google Drive' : 'OneDrive'}
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>

          {/* Step 2: Pick Folder */}
          <Show when={selectedConnection()}>
            {(conn) => (
              <div class="space-y-2">
                <span class="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  2. Choose Cloud Directory
                </span>

                <Show
                  when={conn().provider === 'google_drive'}
                  fallback={
                    <div class="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <div class="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                        <div class="flex items-center gap-1.5 truncate">
                          <Show when={folderStack().length > 0}>
                            <button
                              type="button"
                              onClick={handleNavigateUp}
                              class="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                              aria-label="Go up one folder"
                            >
                              <span class="i-lucide-arrow-left w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </Show>
                          <span class="font-medium text-slate-600 dark:text-slate-300 truncate">
                            OneDrive / {folderStack().map((f) => f.name).join(' / ') || 'Root'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void loadOneDriveFolders(conn(), folderStack().at(-1)?.id)}
                          class="text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          Refresh
                        </button>
                      </div>

                      <div class="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        <Show
                          when={!loadingFolders()}
                          fallback={
                            <div class="p-4 text-xs text-slate-500 text-center">Loading folders...</div>
                          }
                        >
                          <For
                            each={folders()}
                            fallback={
                              <div class="p-4 text-xs text-slate-500 text-center">
                                No subfolders found here.
                              </div>
                            }
                          >
                            {(folder) => (
                              <div class="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60">
                                <button
                                  type="button"
                                  onClick={() => handleEnterFolder(folder)}
                                  class="flex items-center gap-2 text-left flex-1 min-w-0 text-slate-800 dark:text-slate-200"
                                >
                                  <span class="i-lucide-folder w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                                  <span class="truncate">{folder.name}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedFolder(folder);
                                    if (!libraryName().trim()) setLibraryName(folder.name);
                                  }}
                                  class={[
                                    'px-2 py-1 rounded text-[11px] font-semibold transition-colors',
                                    selectedFolder()?.id === folder.id
                                      ? 'bg-sky-600 text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-sky-100 dark:hover:bg-sky-900/60',
                                  ]}
                                >
                                  {selectedFolder()?.id === folder.id ? 'Selected' : 'Select'}
                                </button>
                              </div>
                            )}
                          </For>
                        </Show>
                      </div>
                    </div>
                  }
                >
                  <div class="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div class="text-xs text-slate-600 dark:text-slate-300 truncate pr-2">
                      <Show
                        when={selectedFolder()}
                        fallback={<span>No Google Drive folder selected yet</span>}
                      >
                        {(f) => (
                          <span class="font-semibold text-slate-900 dark:text-white">
                            Folder: {f().name}
                          </span>
                        )}
                      </Show>
                    </div>
                    <button
                      type="button"
                      disabled={!isCloudAvailable() || loadingFolders()}
                      onClick={() => void handleOpenGooglePicker(conn())}
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50 shrink-0"
                    >
                      <span class="i-lucide-folder-search w-3.5 h-3.5" aria-hidden="true" />
                      <span>{loadingFolders() ? 'Opening...' : 'Pick Drive Folder'}</span>
                    </button>
                  </div>
                </Show>
              </div>
            )}
          </Show>

          {/* Step 3: Library Display Name */}
          <div>
            <label
              for="cloud-library-name-input"
              class="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              3. Library Name
            </label>
            <input
              id="cloud-library-name-input"
              type="text"
              value={libraryName()}
              onInput={(e) => setLibraryName(e.currentTarget.value)}
              placeholder="e.g. Band Setlists"
              class="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <Show when={errorMessage()}>
            <p class="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
              <span class="i-lucide-alert-triangle w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{errorMessage()}</span>
            </p>
          </Show>

          {/* Footer */}
          <div class="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => props.onClose()}
              class="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isCloudAvailable() || !selectedConnection() || !selectedFolder() || !libraryName().trim() || submitting()}
              class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg shadow-xs"
            >
              <span class="i-lucide-cloud-upload w-3.5 h-3.5" aria-hidden="true" />
              <span>{submitting() ? 'Mounting...' : 'Mount Cloud Library'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
