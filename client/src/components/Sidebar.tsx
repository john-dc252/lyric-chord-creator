import { publicEnabled } from '../lib/public-library-store';
import { createMemo, createSignal, Show, For } from 'solid-js';
import { useLinkState, useNavigate } from '@solidjs/router';
import { paths } from '../router';
import {
  getTemplateLibraryId,
  localTemplates,
  savedTemplates,
} from '../lib/templates-store';
import { currentUser, isCloudAvailable, isOnline, signOut } from '../lib/auth-store';
import {
  cloudLibraries,
  cloudModalInitialConnectionId,
  cloudModalOpen,
  closeCloudLibraryModal,
  isLibrarySyncing,
  openCloudLibraryModal,
} from '../lib/cloud-libraries-store';
import { theme, toggleTheme } from '../lib/theme';
import {
  isSidebarCollapsed,
  isMobileSidebarOpen,
  closeMobileSidebar,
} from '../lib/sidebar-state';
import AuthModal from './AuthModal';
import AccountModal from './AccountModal';
import CloudLibraryModal from './CloudLibraryModal';

export default function Sidebar() {
  const navigate = useNavigate();
  const aboutLink = useLinkState(() => '/about');
  const [showAuthModal, setShowAuthModal] = createSignal(false, { name: 'sidebar_show_auth' });
  const [showAccountModal, setShowAccountModal] = createSignal(false, {
    name: 'sidebar_show_account',
  });

  const libraryCounts = createMemo(() => {
    const counts = new Map<string, number>();
    for (const tpl of savedTemplates()) {
      const id = getTemplateLibraryId(tpl);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, { name: 'sidebar_library_counts' });

  const navItems = [
    {
      label: 'Editor',
      href: paths,
      path: '/',
      icon: (
        <svg
          class="w-5 h-5 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
        </svg>
      ),
    },
    {
      label: 'Local Library',
      href: paths.gallery,
      path: '/gallery',
      icon: (
        <svg
          class="w-5 h-5 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <path d="M9 7h6" />
          <path d="M9 11h6" />
        </svg>
      ),
      badge: () => localTemplates().length,
    },
    ...(publicEnabled ? [{
      label: 'Public Library',
      href: paths.public,
      path: '/public',
      icon: <span class="i-lucide-globe w-5 h-5" aria-hidden="true" />,
      badge: undefined,
    }] : []),
  ];

  const handleAddCloudLibraryClick = () => {
    closeMobileSidebar();
    if (!currentUser()) {
      setShowAuthModal(true);
    } else {
      openCloudLibraryModal();
    }
  };

  const countForLibrary = (libId: string) => libraryCounts().get(libId) ?? 0;

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      <Show when={isMobileSidebarOpen()}>
        <div
          class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-40 lg:hidden animate-fade-in"
          onClick={closeMobileSidebar}
          aria-hidden="true"
        />
      </Show>

      {/* Desktop spacer */}
      <div
        class={['hidden lg:block shrink-0', isSidebarCollapsed() ? 'w-16' : 'w-60']}
        aria-hidden="true"
      />

      {/* Sidebar Container */}
      <aside
        class={[
          'fixed lg:absolute top-12 lg:top-0 bottom-0 left-0 z-40 flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-[width,transform] duration-200 ease-in-out select-none shadow-lg lg:shadow-none overflow-hidden',
          isMobileSidebarOpen() ? 'translate-x-0 w-60' : '-translate-x-full lg:translate-x-0',
          isSidebarCollapsed() && !isMobileSidebarOpen() ? 'lg:w-16' : 'lg:w-60',
        ]}
      >
        {/* Main Navigation List */}
        <nav class="flex-1 px-2.5 py-3 space-y-1.5 overflow-y-auto overflow-x-hidden">
          <For each={navItems}>
            {(item) => {
              const active = useLinkState(() => item.path, {
                end: item.path === '/',
              }).active;
              return (
                <a
                  href={item.href}
                  onClick={closeMobileSidebar}
                  class={[
                    'group relative flex items-center justify-start w-full px-2.5 py-2.5 rounded-lg text-xs font-semibold transition-colors duration-150 no-underline overflow-hidden',
                    active()
                      ? 'bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 font-bold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200',
                  ]}
                  title={isSidebarCollapsed() && !isMobileSidebarOpen() ? item.label : undefined}
                >
                  <Show when={active()}>
                    <span class="absolute left-0 top-1.5 bottom-1.5 w-1 bg-sky-600 dark:bg-sky-500 rounded-r-full" />
                  </Show>

                  <div
                    class={[
                      'w-5 h-5 shrink-0 flex items-center justify-center transition-colors',
                      active()
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200',
                    ]}
                  >
                    {item.icon}
                  </div>

                  <div
                    class={[
                      'ml-3 flex-1 flex items-center justify-between whitespace-nowrap overflow-hidden transition-opacity duration-150',
                      isSidebarCollapsed() && !isMobileSidebarOpen()
                        ? 'opacity-0 w-0 pointer-events-none'
                        : 'opacity-100',
                    ]}
                  >
                    <span class="truncate">{item.label}</span>
                    <Show when={item.badge?.() !== undefined}>
                      <span class="ml-2 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {item.badge?.()}
                      </span>
                    </Show>
                  </div>
                </a>
              );
            }}
          </For>

          {/* Cloud Libraries Section */}
          <div class="pt-3 mt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1">
            <Show when={!isSidebarCollapsed() || isMobileSidebarOpen()}>
              <div class="px-2.5 pb-1 flex items-center justify-between">
                <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Cloud Libraries
                </span>
                <button
                  type="button"
                  disabled={!isCloudAvailable()}
                  onClick={handleAddCloudLibraryClick}
                  class="p-0.5 rounded text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title={isCloudAvailable() ? 'Add Cloud Library' : 'Unavailable offline'}
                  aria-label="Add Cloud Library"
                >
                  <span class="i-lucide-plus w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </Show>

            <For each={cloudLibraries()}>
              {(lib) => {
                const libPath = `/library/${lib.id}`;
                const active = useLinkState(() => libPath).active;
                return (
                  <a
                    href={`#${libPath}`}
                    onClick={closeMobileSidebar}
                    class={[
                      'group relative flex items-center justify-start w-full px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors duration-150 no-underline overflow-hidden',
                      active()
                        ? 'bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 font-bold shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200',
                    ]}
                    title={lib.name}
                  >
                    <Show when={active()}>
                      <span class="absolute left-0 top-1.5 bottom-1.5 w-1 bg-sky-600 dark:bg-sky-500 rounded-r-full" />
                    </Show>

                    <div class="w-5 h-5 shrink-0 flex items-center justify-center">
                      <span
                        class={[
                          isLibrarySyncing(lib.id)
                            ? 'i-lucide-refresh-cw w-4 h-4 animate-spin text-sky-500'
                            : 'i-lucide-cloud w-4 h-4',
                        ]}
                        aria-hidden="true"
                      />
                    </div>

                    <div
                      class={[
                        'ml-3 flex-1 flex items-center justify-between whitespace-nowrap overflow-hidden transition-opacity duration-150',
                        isSidebarCollapsed() && !isMobileSidebarOpen()
                          ? 'opacity-0 w-0 pointer-events-none'
                          : 'opacity-100',
                      ]}
                    >
                      <span class="truncate">{lib.name}</span>
                      <span class="ml-2 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {countForLibrary(lib.id)}
                      </span>
                    </div>
                  </a>
                );
              }}
            </For>

            <button
              type="button"
              disabled={!isCloudAvailable()}
              onClick={handleAddCloudLibraryClick}
              class="w-full flex items-center justify-start px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-sky-600 dark:hover:text-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors overflow-hidden"
              title={isCloudAvailable() ? 'Add Cloud Library' : 'Unavailable offline'}
            >
              <div class="w-5 h-5 shrink-0 flex items-center justify-center">
                <span class="i-lucide-folder-plus w-4 h-4" aria-hidden="true" />
              </div>
              <div
                class={[
                  'ml-3 flex-1 text-left whitespace-nowrap overflow-hidden transition-opacity duration-150',
                  isSidebarCollapsed() && !isMobileSidebarOpen()
                    ? 'opacity-0 w-0 pointer-events-none'
                    : 'opacity-100',
                ]}
              >
                <span class="truncate">Add Cloud Library</span>
              </div>
            </button>
          </div>
        </nav>

        {/* Bottom Section: Account, About, and Theme Toggle */}
        <div class="p-2.5 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-1 overflow-hidden">
          {/* Account / Sign In */}
          <Show
            when={currentUser()}
            fallback={
              <button
                type="button"
                disabled={!isCloudAvailable()}
                onClick={() => {
                  closeMobileSidebar();
                  setShowAuthModal(true);
                }}
                class="w-full flex items-center justify-start px-2.5 py-2.5 rounded-lg text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors overflow-hidden"
                title={isCloudAvailable() ? 'Sign In' : !isOnline() ? 'Offline — Sign In unavailable' : 'Sync server unavailable'}
              >
                <div class="w-5 h-5 shrink-0 flex items-center justify-center">
                  <span class="i-lucide-log-in w-4 h-4" aria-hidden="true" />
                </div>
                <div
                  class={[
                    'ml-3 flex-1 text-left whitespace-nowrap overflow-hidden transition-opacity duration-150',
                    isSidebarCollapsed() && !isMobileSidebarOpen()
                      ? 'opacity-0 w-0 pointer-events-none'
                      : 'opacity-100',
                  ]}
                >
                  <span class="truncate">Sign In (SSO)</span>
                </div>
              </button>
            }
          >
            {(user) => (
              <div class="flex items-center justify-between px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    closeMobileSidebar();
                    setShowAccountModal(true);
                  }}
                  class="flex items-center min-w-0 flex-1 text-left hover:opacity-85 transition-opacity"
                  title="Account Settings & Linked Sign-In Methods"
                >
                  <div class="w-5 h-5 rounded-full bg-sky-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    {user().displayName.charAt(0).toUpperCase()}
                  </div>
                  <div
                    class={[
                      'ml-2.5 min-w-0 transition-opacity duration-150',
                      isSidebarCollapsed() && !isMobileSidebarOpen()
                        ? 'opacity-0 w-0 pointer-events-none'
                        : 'opacity-100',
                    ]}
                  >
                    <div class="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                      {user().displayName}
                    </div>
                    <div class="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {user().email}
                    </div>
                  </div>
                </button>
                <Show when={!isSidebarCollapsed() || isMobileSidebarOpen()}>
                  <button
                    type="button"
                    disabled={!isCloudAvailable()}
                    onClick={() => void signOut()}
                    class="p-1 rounded text-slate-400 hover:text-rose-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                    title={isCloudAvailable() ? 'Sign Out' : 'Unavailable offline'}
                    aria-label="Sign Out"
                  >
                    <span class="i-lucide-log-out w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </Show>
              </div>
            )}
          </Show>

          {/* About Link */}
          <a
            href={paths.about}
            onClick={closeMobileSidebar}
            class={[
              'group relative flex items-center justify-start w-full px-2.5 py-2.5 rounded-lg text-xs font-semibold transition-colors duration-150 no-underline overflow-hidden',
              aboutLink.active()
                ? 'bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 font-bold shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200',
            ]}
            title={isSidebarCollapsed() && !isMobileSidebarOpen() ? 'About' : undefined}
          >
            <Show when={aboutLink.active()}>
              <span class="absolute left-0 top-1.5 bottom-1.5 w-1 bg-sky-600 dark:bg-sky-500 rounded-r-full" />
            </Show>

            <div class="w-5 h-5 shrink-0 flex items-center justify-center text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200">
              <svg
                class="w-5 h-5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </div>

            <div
              class={[
                'ml-3 flex-1 flex items-center whitespace-nowrap overflow-hidden transition-opacity duration-150',
                isSidebarCollapsed() && !isMobileSidebarOpen()
                  ? 'opacity-0 w-0 pointer-events-none'
                  : 'opacity-100',
              ]}
            >
              <span class="truncate">About</span>
            </div>
          </a>

          {/* Theme Toggle Button */}
          <button
            type="button"
            onClick={toggleTheme}
            class="w-full flex items-center justify-start px-2.5 py-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200 transition-colors overflow-hidden"
            title={`Switch to ${theme() === 'dark' ? 'Light' : 'Dark'} Mode`}
          >
            <div class="w-5 h-5 shrink-0 flex items-center justify-center">
              {theme() === 'dark' ? (
                <span class="i-lucide-sun w-5 h-5 text-amber-500" aria-hidden="true" />
              ) : (
                <span class="i-lucide-moon w-5 h-5 text-indigo-400" aria-hidden="true" />
              )}
            </div>
            <div
              class={[
                'ml-3 flex-1 flex items-center whitespace-nowrap overflow-hidden transition-opacity duration-150 text-left',
                isSidebarCollapsed() && !isMobileSidebarOpen()
                  ? 'opacity-0 w-0 pointer-events-none'
                  : 'opacity-100',
              ]}
            >
              <span class="truncate">
                {theme() === 'dark' ? 'Light Mode' : 'Dark Mode'}
              </span>
            </div>
          </button>
        </div>
      </aside>

      <Show when={showAuthModal()}>
        <AuthModal onClose={() => setShowAuthModal(false)} />
      </Show>

      <Show when={showAccountModal()}>
        <AccountModal onClose={() => setShowAccountModal(false)} />
      </Show>

      <Show when={cloudModalOpen()}>
        <CloudLibraryModal
          initialConnectionId={cloudModalInitialConnectionId()}
          onCreated={(lib) => {
            navigate(`/library/${lib.id}`);
          }}
          onClose={closeCloudLibraryModal}
        />
      </Show>
    </>
  );
}
