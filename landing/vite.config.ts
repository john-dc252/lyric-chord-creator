import presetWind4 from '@unocss/preset-wind4';
import { presetIcons } from 'unocss';
import UnoCSS from 'unocss/vite';
import { defineConfig, loadEnv } from 'vite';
import { sharedIconsOptions, sharedUnoTheme } from '../uno.config.ts';

function buildRobotsTxt(siteUrl: string, allowIndexing: boolean): string {
  return allowIndexing
    ? `\
User-agent: *
Allow: /

Sitemap: ${siteUrl}/sitemap.xml
`
    : `\
User-agent: *
Disallow: /
`;
}

function buildSitemapXml(siteUrl: string): string {
  return `\
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${siteUrl}/</loc>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${siteUrl}/privacy/</loc>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
  </url>
</urlset>
`;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const appUrl = (
    env.VITE_APP_URL ||
    process.env.VITE_APP_URL ||
    'https://editor.lyric-chord-creator.app'
  )
    .trim()
    .replace(/\/+$/, '');
  // Public origin of this landing page, used for canonical/og URLs, robots.txt and sitemap.xml.
  const siteUrl = (
    env.VITE_SITE_URL ||
    process.env.VITE_SITE_URL ||
    'https://lyric-chord-creator.app'
  )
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
            source: buildRobotsTxt(siteUrl, allowIndexing),
          });
          if (allowIndexing) {
            this.emitFile({
              type: 'asset',
              fileName: 'sitemap.xml',
              source: buildSitemapXml(siteUrl),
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
      rolldownOptions: {
        input: {
          main: 'index.html',
          privacy: 'privacy/index.html',
        },
      },
    },
  };
});
