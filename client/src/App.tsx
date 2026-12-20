import {Title} from '@solidjs/meta';
import {createEffect, Loading, onSettled, Show} from 'solid-js';
import '@unocss/reset/tailwind.css';
import 'virtual:uno.css';
import {Router} from './router';
import {useRegisterSW} from "virtual:pwa-register/solid";
import AppLayout from './components/AppLayout';
import TestVersionModal from './components/TestVersionModal';
import UpdateAvailableModal from './components/UpdateAvailableModal';
import {isUpdatePromptOpen, registration, remindUpdateLater, setRegistration, showUpdatePrompt} from './lib/sw-update';
import './App.css';

const SERVICE_WORKER_UPDATE_INTERVAL_MILLIS = 60 * 60 * 1000;

export default function App() {
  const {updateServiceWorker} = useRegisterSW({
    immediate: true,
    onNeedRefresh: showUpdatePrompt,
    onRegisteredSW(_swScriptUrl, reg) {
      console.log('@Lyric-Chord Creator - Service Worker Registered');

      if (!reg) {
        return;
      }
      setRegistration(reg);
    },

    onRegisterError(error) {
      console.error('@Lyric-Chord Creator - Service worker registration error', error);
    },
  });

  createEffect(
    () => registration(),
    (reg) => {
      if (!reg || typeof document === 'undefined') return;

      if (reg.waiting) {
        showUpdatePrompt();
      }

      const triggerUpdate = () => {
        reg.update().catch(() => {});
      };

      triggerUpdate();

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          triggerUpdate();
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      const intervalId = setInterval(triggerUpdate, SERVICE_WORKER_UPDATE_INTERVAL_MILLIS);

      return () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        clearInterval(intervalId);
      };
    },
  );

  onSettled(() => {
    if (typeof window === 'undefined') return;

    const MAX_RETRIES = 5;
    const RETRY_KEY = 'lyric_chord_creator.vite_preload_retry_count';

    let refreshing = false;
    const handleControllerChange = () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    };

    navigator.serviceWorker?.addEventListener('controllerchange', handleControllerChange);

    const handlePreloadError = (event: Event) => {
      const retryCount = parseInt(sessionStorage.getItem(RETRY_KEY) || '0', 10);
      if (retryCount >= MAX_RETRIES) {
        console.error(`@Lyric-Chord Creator - Dynamic chunk preload failed after ${MAX_RETRIES} attempts.`, event);
        return;
      }

      sessionStorage.setItem(RETRY_KEY, (retryCount + 1).toString());
      window.location.reload();
    };

    window.addEventListener('vite:preloadError', handlePreloadError);

    // Reset retry counters once session has been stable
    const resetTimer = setTimeout(() => {
      sessionStorage.removeItem(RETRY_KEY);
      sessionStorage.removeItem('lyric_chord_creator.pwa_asset_retry_count');
    }, 5000);

    return () => {
      clearTimeout(resetTimer);
      navigator.serviceWorker?.removeEventListener('controllerchange', handleControllerChange);
      window.removeEventListener('vite:preloadError', handlePreloadError);
    };
  });

  return (
    <Router>
      {(props) => (
        <AppLayout>
          <Title>Lyric-Chord Creator</Title>
          <TestVersionModal />
          <Loading fallback={<main class="p-8 text-center text-slate-500">Loading…</main>}>
            {props.children}
          </Loading>
          <Show when={isUpdatePromptOpen()}>
            <UpdateAvailableModal onUpdate={() => updateServiceWorker()} onLater={remindUpdateLater} />
          </Show>
        </AppLayout>
      )}
    </Router>
  );
}
