import { createSignal, Show } from 'solid-js';
import { publicApi, usePublicRead, type Contributor } from '../lib/public-library-store';
import { input, secondary } from './PublicCommon';
export function UsernameSettings(props: {
  publishing?: boolean;
  onExpired?: () => void;
  children?: import('@solidjs/web').JSX.Element;
}) {
  const { data, error, retry } = usePublicRead<Contributor>(() => 'contributor');
  const [message, setMessage] = createSignal('', { name: 'username_message' });
  const [busy, setBusy] = createSignal(false, { name: 'username_busy' });
  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const username = String(new FormData(e.currentTarget).get('username'))
      .trim()
      .replace(/^@/, '')
      .toLowerCase();
    if (
      data()?.username &&
      username !== data()?.username &&
      !confirm(
        'Change your username to @' +
          username +
          ' on all publications? Your old name is reserved for 30 days.',
      )
    )
      return;
    setBusy(true);
    setMessage('');
    try {
      await publicApi('contributor', 'PUT', { username });
      retry();
    } catch (e) {
      setMessage((e as Error).message);
      retry();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section class="text-sm space-y-2">
      <Show when={error()}>
        <button
          class={secondary}
          onClick={() => (error() === 401 && props.onExpired ? props.onExpired() : retry())}
        >
          {error() === 401 && props.onExpired
            ? 'Session expired. Sign in again'
            : 'Unable to load username. Retry'}
        </button>
      </Show>
      <Show when={data()} keyed>
        {(info) => (
          <>
            <Show when={info.username}>
              <p>
                Public username <strong>@{info.username}</strong>
              </p>
            </Show>
            <Show when={!props.publishing || !info.username}>
              <form class="space-y-2" onSubmit={submit}>
                <label>
                  {info.username ? 'Change username' : 'Choose a public username'}
                  <input
                    class={input}
                    required
                    name="username"
                    pattern="@?[A-Za-z0-9_]{3,30}"
                    placeholder="@username"
                    autocomplete="off"
                  />
                </label>
                <p class="text-xs">
                  Use 3–30 letters (A–Z), digits or underscores. Only required to publish. Changes
                  update all your bylines.
                </p>
                <p>
                  {info.changesRemaining} of 2 changes remaining in seven days.{' '}
                  {info.nextEligibleAt
                    ? 'Next change available ' + new Date(info.nextEligibleAt).toLocaleString()
                    : ''}
                </p>
                <button class={secondary} disabled={busy() || !info.changesRemaining}>
                  {info.username ? 'Change username' : 'Claim username'}
                </button>
              </form>
            </Show>
            <Show when={info.username}>{props.children}</Show>
          </>
        )}
      </Show>
      <p role="status">{message()}</p>
    </section>
  );
}
