import { createEffect, createSignal, onSettled, Show, type ParentProps } from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { paths } from '../router';
import Sidebar from './Sidebar';
import RemoteConflictModal from './RemoteConflictModal';
import { toggleSidebar, isSidebarCollapsed } from '../lib/sidebar-state';
import { refreshAuth, setIsOnline } from '../lib/auth-store';
import { openCloudLibraryModal, refreshCloudLibraries } from '../lib/cloud-libraries-store';

function formatOAuthNotice(kind: 'auth' | 'storage', code: string): string {
  if (code === 'cancelled' || code === 'access_denied') {
    return kind === 'auth'
      ? 'Sign-in was cancelled.'
      : 'Cloud storage connection was cancelled.';
  }
  if (code === 'provider_not_configured') {
    return kind === 'auth'
      ? 'This sign-in option is currently unavailable.'
      : 'This cloud storage option is currently unavailable.';
  }
  if (code === 'already_linked') {
    return 'That account is already linked to another Lyric-Chord Creator profile.';
  }
  return kind === 'auth'
    ? 'Unable to sign in right now. Please try again.'
    : 'Unable to connect cloud storage right now. Please try again.';
}

export default function AppLayout(props: ParentProps) {
  const [searchParams, setSearchParams] = useSearchParams<{
    connected?: string;
    linked?: string;
    authError?: string;
    storageError?: string;
  }>();
  const [oauthNotice, setOauthNotice] = createSignal<string | null>(null, {
    name: 'layout_oauth_notice',
  });

  onSettled(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setIsOnline(true);
      void refreshAuth().then((user) => {
        if (user) {
          void refreshCloudLibraries();
        }
      });
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    setIsOnline(navigator.onLine);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (navigator.onLine) {
      void refreshAuth().then((user) => {
        if (user) {
          void refreshCloudLibraries();
        }
      });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  });

  createEffect(
    () => {
      const raw = searchParams.connected;
      return Array.isArray(raw) ? raw[0] : raw;
    },
    (connectedId) => {
      if (!connectedId) return;
      setSearchParams({ connected: undefined }, { replace: true });
      void refreshAuth().then((user) => {
        if (user) {
          void refreshCloudLibraries();
          openCloudLibraryModal(connectedId);
        }
      });
    },
  );

  createEffect(
    () => {
      const rawLinked = searchParams.linked;
      return Array.isArray(rawLinked) ? rawLinked[0] : rawLinked;
    },
    (provider) => {
      if (!provider) return;
      setSearchParams({ linked: undefined }, { replace: true });
      const label = provider === 'google' ? 'Google' : provider === 'microsoft' ? 'Microsoft' : provider;
      setOauthNotice(`${label} account linked for sign-in.`);
      const timer = setTimeout(() => setOauthNotice(null), 5000);
      return () => clearTimeout(timer);
    },
  );

  createEffect(
    () => {
      const rawAuth = searchParams.authError;
      const rawStorage = searchParams.storageError;
      const authCode = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
      const storageCode = Array.isArray(rawStorage) ? rawStorage[0] : rawStorage;
      if (authCode) return { kind: 'auth' as const, code: authCode };
      if (storageCode) return { kind: 'storage' as const, code: storageCode };
      return null;
    },
    (err) => {
      if (!err) return;
      setSearchParams({ authError: undefined, storageError: undefined }, { replace: true });
      setOauthNotice(formatOAuthNotice(err.kind, err.code));
      const timer = setTimeout(() => setOauthNotice(null), 5000);
      return () => clearTimeout(timer);
    },
  );

  return (
    <div class="flex flex-col h-screen w-screen overflow-hidden bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans antialiased transition-colors">
      {/* Global Top Application Header Bar with Hamburger and Logo */}
      <header class="h-12 flex items-center justify-between px-3 sm:px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 z-50 select-none shadow-xs">
        <div class="flex items-center gap-3">
          {/* Hamburger Sidebar Toggle Button */}
          <button
            type="button"
            onClick={toggleSidebar}
            class="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500"
            aria-label="Toggle navigation sidebar"
            title={isSidebarCollapsed() ? 'Expand navigation' : 'Collapse navigation'}
          >
            <svg
              class="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          {/* Logo & Application Brand */}
          <a
            href={paths()}
            class="flex items-center gap-2.5 no-underline group"
            title="Lyric-Chord Creator"
          >
            <div class="w-7 h-7 rounded-lg bg-sky-600 dark:bg-sky-500 flex items-center justify-center text-white shadow-xs group-hover:scale-105 transition-transform shrink-0">
              <svg
                class="w-4 h-4 text-white"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M9 18V5l11-2v13" />
                <path d="M9 9l11-2" />
                <circle cx="6" cy="18" r="3" fill="currentColor" />
                <circle cx="17" cy="16" r="3" fill="currentColor" />
              </svg>
            </div>
            <span class="font-bold text-sm text-slate-900 dark:text-white tracking-tight leading-none">
              Lyric-Chord Creator
            </span>
            <span class="text-sm font-bold bg-indigo px-2 rounded-2">v{import.meta.env.APP_VERSION}</span>
          </a>
        </div>
      </header>

      {/* Main Workspace Body: Sidebar on Left, Content on Right */}
      <div class="flex-1 flex min-h-0 overflow-hidden relative">
        <Sidebar />
        <main class="flex-1 min-w-0 h-full overflow-hidden flex flex-col">
          {props.children}
        </main>
      </div>

      {/* Global Remote Cloud Conflict Resolution Modal */}
      <RemoteConflictModal />

      {/* OAuth cancellation / error toast */}
      <Show when={oauthNotice()}>
        {(msg) => (
          <div
            role="status"
            class="fixed bottom-4 right-4 z-50 flex items-center gap-2.5 bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-2.5 rounded-lg shadow-xl text-xs font-semibold border border-slate-700 dark:border-slate-200 animate-fade-in"
          >
            <span class="i-lucide-info w-4 h-4 text-amber-400 dark:text-amber-600 shrink-0" aria-hidden="true" />
            <span>{msg()}</span>
            <button
              type="button"
              onClick={() => setOauthNotice(null)}
              class="p-0.5 rounded hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors"
              aria-label="Dismiss notification"
            >
              <span class="i-lucide-x w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </Show>
    </div>
  );
}
