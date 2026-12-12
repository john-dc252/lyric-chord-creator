import presetWind4 from '@unocss/preset-wind4';
import { presetIcons } from 'unocss';
import UnoCSS from 'unocss/vite';
import { defineConfig, loadEnv } from 'vite';
import { sharedIconsOptions, sharedUnoTheme } from '../uno.config.ts';

const DEFAULT_APP_URL = 'https://editor.lyric-chord-creator.app';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const appUrl = (env.VITE_APP_URL || process.env.VITE_APP_URL || DEFAULT_APP_URL)
    .trim()
    .replace(/\/+$/, '');

  return {
    plugins: [
      UnoCSS({
        presets: [presetWind4(), presetIcons(sharedIconsOptions)],
        theme: sharedUnoTheme,
      }),
      {
        name: 'inject-app-url',
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            return html.replaceAll('%VITE_APP_URL%', appUrl);
          },
        },
      },
    ],
    server: {
      port: 3001,
    },
    build: {
      target: 'esnext',
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
