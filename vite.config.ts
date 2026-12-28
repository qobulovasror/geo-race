import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import { page, robots, sitemap } from './scripts/pages';
import type { Words } from './src/i18n';

const LANGS = `${import.meta.dirname}/src/lang`;

export default defineConfig(({ isSsrBuild, command }) => ({
  // The server becomes one file that runs without node_modules.
  ssr: isSsrBuild ? { noExternal: true } : {},
  // The licences of what the page contains have to travel with it.
  build: { license: isSsrBuild ? false : { fileName: 'licenses.txt' } },
  plugins: [
    {
      name: 'rooms',
      configureServer(vite) {
        // Tests run without a web server and need no rooms.
        vite.httpServer?.once('listening', async () => {
          const { serveRooms } = await vite.ssrLoadModule('/src/server.ts');
          serveRooms(vite.httpServer);
        });
      },
    },
    {
      name: 'pages',
      // The copy for itch.io stays one page: search engines should find the site itself.
      apply: () => command === 'build' && !isSsrBuild && !process.env.VITE_HOME,
      enforce: 'post',
      async generateBundle(_, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') throw new Error('No page was built');
        const codes = readdirSync(LANGS).map((f) => f.replace('.ts', ''));
        const html = String(index.source);
        for (const code of codes) {
          const words = ((await import(`${LANGS}/${code}.ts`)) as { default: Words }).default;
          const source = page(html, code, words, codes);
          if (code === 'en') index.source = source;
          else this.emitFile({ type: 'asset', fileName: `${code}/index.html`, source });
        }
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(codes) });
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots });
      },
    },
  ],
}));
