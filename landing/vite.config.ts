import presetWind4 from '@unocss/preset-wind4';
import { presetIcons } from 'unocss';
import UnoCSS from 'unocss/vite';
import { defineConfig, loadEnv } from 'vite';
import { sharedIconsOptions, sharedUnoTheme } from '../uno.config.ts';

const DEFAULT_APP_URL = 'https://editor.lyric-chord-creator.app';
const DEFAULT_SITE_URL = 'https://lyric-chord-creator.app';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const appUrl = (env.VITE_APP_URL || process.env.VITE_APP_URL || DEFAULT_APP_URL)
    .trim()
    .replace(/\/+$/, '');
  // Public origin of this landing page, used for canonical/og URLs, robots.txt and sitemap.xml.
  const siteUrl = (env.VITE_SITE_URL || process.env.VITE_SITE_URL || DEFAULT_SITE_URL)
    .trim()
    .replace(/\/+$/, '');
  // Set VITE_ALLOW_INDEXING=false on staging deployments to keep them out of search engines.
  const allowIndexing =
    (env.VITE_ALLOW_INDEXING || process.env.VITE_ALLOW_INDEXING || 'true').trim() !== 'false';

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
            return html.replaceAll('%VITE_APP_URL%', appUrl).replaceAll('%VITE_SITE_URL%', siteUrl);
          },
        },
      },
      {
        name: 'emit-seo-files',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'robots.txt',
            source: allowIndexing
              ? `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`
              : 'User-agent: *\nDisallow: /\n',
          });
          if (allowIndexing) {
            this.emitFile({
              type: 'asset',
              fileName: 'sitemap.xml',
              source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${siteUrl}/</loc>\n    <changefreq>monthly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`,
            });
          }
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
