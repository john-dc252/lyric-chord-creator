import { UsernameSettings } from './UsernameSettings';
import { publicEnabled } from '../lib/public-library-store';
import { createSignal, For, Show } from 'solid-js';
import { getOidcLinkUrl } from '../lib/api-client';
import {
  configuredProviders,
  currentUser,
  disconnectStorageConnection,
  isCloudAvailable,
  linkedIdentities,
  signOut,
  storageConnections,
  unlinkIdentity,
} from '../lib/auth-store';
import { refreshCloudLibraries } from '../lib/cloud-libraries-store';

interface AccountModalProps {
  onClose: () => void;
}

export default function AccountModal(props: AccountModalProps) {
  const [busyKey, setBusyKey] = createSignal<string | null>(null, { name: 'account_modal_busy' });
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null, {
    name: 'account_modal_error',
  });

  const currentHash = () =>
    typeof window !== 'undefined' ? window.location.hash || '#/gallery' : '#/gallery';

  const identityFor = (provider: 'google' | 'microsoft') =>
    linkedIdentities().find((id) => id.provider === provider) ?? null;

  const canUnlink = () => linkedIdentities().length > 1;

  const handleLink = (provider: 'google' | 'microsoft') => {
    window.location.href = getOidcLinkUrl(provider, currentHash());
  };

  const handleUnlink = async (provider: 'google' | 'microsoft') => {
    setErrorMessage(null);
    setBusyKey(`unlink-${provider}`);
    try {
      await unlinkIdentity(provider);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to unlink this sign-in method right now.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisconnectStorage = async (id: string) => {
    setErrorMessage(null);
    setBusyKey(`storage-${id}`);
    try {
      await disconnectStorageConnection(id);
      await refreshCloudLibraries();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to disconnect cloud storage right now.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleSignOut = async () => {
    setBusyKey('signout');
    await signOut();
    props.onClose();
  };

  const providerRows: {
    id: 'google' | 'microsoft';
    label: string;
    icon: string;
    configured: () => boolean;
  }[] = [
    {
      id: 'google',
      label: 'Google',
      icon: `${import.meta.env.BASE_URL}brand-google.svg`,
      configured: () => configuredProviders().google,
    },
    {
      id: 'microsoft',
      label: 'Microsoft',
      icon: `${import.meta.env.BASE_URL}brand-microsoft.svg`,
      configured: () => configuredProviders().microsoft,
    },
  ];

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div
        class="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
      >
        {/* Header */}
        <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-8 h-8 rounded-full bg-sky-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
              {(currentUser()?.displayName || 'U').charAt(0).toUpperCase()}
            </div>
            <div class="min-w-0">
              <h2 id="account-modal-title" class="font-bold text-sm text-slate-900 dark:text-white truncate">
                {currentUser()?.displayName || 'Account'}
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 truncate">
                {currentUser()?.email}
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

        {/* Body */}
        <div class="p-5 flex flex-col gap-5">
          <Show when={publicEnabled}><UsernameSettings /></Show>
          {/* Linked Sign-In Methods */}
          <div class="flex flex-col gap-2.5">
            <div>
              <h3 class="text-xs font-bold text-slate-800 dark:text-slate-100">
                Sign-In Methods
              </h3>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">
                Link Google and Microsoft to sign into this same account with either provider.
              </p>
            </div>

            <div class="flex flex-col gap-2">
              <For each={providerRows}>
                {(row) => {
                  const linked = () => identityFor(row.id);
                  return (
                    <div class="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <img
                          src={row.icon}
                          alt=""
                          aria-hidden="true"
                          class="w-4 h-4 shrink-0"
                        />
                        <div class="min-w-0">
                          <div class="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {row.label}
                          </div>
                          <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {linked() ? linked()?.email : 'Not linked'}
                          </div>
                        </div>
                      </div>

                      <Show
                        when={linked()}
                        fallback={
                          <button
                            type="button"
                            disabled={!isCloudAvailable() || !row.configured() || busyKey() !== null}
                            onClick={() => handleLink(row.id)}
                            class="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                          >
                            Link
                          </button>
                        }
                      >
                        <button
                          type="button"
                          disabled={!isCloudAvailable() || !canUnlink() || busyKey() !== null}
                          onClick={() => void handleUnlink(row.id)}
                          title={
                            canUnlink()
                              ? `Unlink ${row.label}`
                              : 'Keep at least one sign-in method linked'
                          }
                          class="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                        >
                          {busyKey() === `unlink-${row.id}` ? 'Unlinking...' : 'Unlink'}
                        </button>
                      </Show>
                    </div>
                  );
                }}
              </For>
            </div>
          </div>

          {/* Connected Cloud Storage */}
          <div class="flex flex-col gap-2.5">
            <h3 class="text-xs font-bold text-slate-800 dark:text-slate-100">
              Connected Cloud Storage
            </h3>

            <Show
              when={storageConnections().length > 0}
              fallback={
                <p class="text-[11px] text-slate-500 dark:text-slate-400">
                  No cloud storage accounts connected yet.
                </p>
              }
            >
              <div class="flex flex-col gap-2">
                <For each={storageConnections()}>
                  {(conn) => (
                    <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50">
                      <div class="min-w-0">
                        <div class="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {conn.accountEmail}
                        </div>
                        <div class="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {conn.provider === 'google_drive' ? 'Google Drive' : 'OneDrive'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!isCloudAvailable() || busyKey() !== null}
                        onClick={() => void handleDisconnectStorage(conn.id)}
                        class="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                      >
                        {busyKey() === `storage-${conn.id}` ? 'Removing...' : 'Disconnect'}
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>

          <Show when={errorMessage()}>
            <p class="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
              <span class="i-lucide-alert-triangle w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{errorMessage()}</span>
            </p>
          </Show>
        </div>

        {/* Footer */}
        <div class="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between">
          <button
            type="button"
            disabled={!isCloudAvailable() || busyKey() !== null}
            onClick={() => void handleSignOut()}
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40 rounded-lg transition-colors"
          >
            <span class="i-lucide-log-out w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
          <button
            type="button"
            onClick={() => props.onClose()}
            class="px-3.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
