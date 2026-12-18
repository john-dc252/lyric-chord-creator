import { Show } from 'solid-js';
import { getOidcLoginUrl } from '../lib/api-client';
import { configuredProviders, isCloudAvailable, isOnline } from '../lib/auth-store';

interface AuthModalProps {
  onClose: () => void;
}

export default function AuthModal(props: AuthModalProps) {
  const currentHash = () => (typeof window !== 'undefined' ? window.location.hash || '#/gallery' : '#/gallery');

  const handleSignIn = (provider: 'google' | 'microsoft') => {
    window.location.href = getOidcLoginUrl(provider, currentHash());
  };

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
        aria-labelledby="auth-modal-title"
      >
        {/* Header */}
        <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-sky-100 dark:bg-sky-950/80 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <span class="i-lucide-cloud w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="auth-modal-title" class="font-bold text-sm text-slate-900 dark:text-white">
                Sign In
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                Authenticate via OpenID Connect (OIDC)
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
        <div class="p-5 flex flex-col gap-4">
          <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Sign in with Google or Microsoft to publish or report public templates, or connect Google Drive or OneDrive as{' '}
            <strong class="text-slate-900 dark:text-white">Cloud Libraries</strong>. Your chord
            sheets stay as plain <code class="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.lcct.txt</code>{' '}
            files in the folders you choose.
          </p>

          <Show when={!isCloudAvailable()}>
            <div class="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <span class="i-lucide-wifi-off w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {!isOnline()
                  ? 'You are currently offline. Cloud sign-in is unavailable, while your Local Library continues working offline.'
                  : 'The sync server is currently unreachable. Your Local Library continues working completely offline.'}
              </span>
            </div>
          </Show>

          <div class="flex flex-col gap-3">
            <button
              type="button"
              disabled={!isCloudAvailable() || !configuredProviders().google}
              onClick={() => handleSignIn('google')}
              class="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <img
                src={`${import.meta.env.BASE_URL}brand-google.svg`}
                alt=""
                aria-hidden="true"
                class="w-4 h-4 shrink-0"
              />
              <span>Continue with Google</span>
            </button>

            <button
              type="button"
              disabled={!isCloudAvailable() || !configuredProviders().microsoft}
              onClick={() => handleSignIn('microsoft')}
              class="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <img
                src={`${import.meta.env.BASE_URL}brand-microsoft.svg`}
                alt=""
                aria-hidden="true"
                class="w-4 h-4 shrink-0"
              />
              <span>Continue with Microsoft</span>
            </button>
          </div>

          <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Signing in only verifies your identity (<code class="font-mono">openid email profile</code>).
            Cloud folder permissions are requested separately when you add a Cloud Library.
          </p>
        </div>
      </div>
    </div>
  );
}
