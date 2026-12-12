import '@unocss/reset/tailwind.css';
import 'virtual:uno.css';

const THEME_KEY = 'scgt_theme';

function getTheme(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function updateThemeButton() {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const dark = getTheme() === 'dark';
  btn.setAttribute('aria-label', `Switch to ${dark ? 'Light' : 'Dark'} Mode`);
  btn.setAttribute('title', `Switch to ${dark ? 'Light' : 'Dark'} Mode`);
}

function applyTheme(next: 'light' | 'dark') {
  document.documentElement.classList.toggle('dark', next === 'dark');
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // ignore storage restrictions
  }
  updateThemeButton();
}

// Wire theme toggle
const toggleBtn = document.getElementById('theme-toggle');
toggleBtn?.addEventListener('click', () => {
  applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
});
updateThemeButton();
