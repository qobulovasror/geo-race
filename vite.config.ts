import { defineConfig } from 'vite';

export default defineConfig(({ isSsrBuild }) => ({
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
  ],
}));
