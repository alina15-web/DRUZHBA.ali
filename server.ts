// Standalone local server (API + Vite dev middleware). On Netlify the API runs
// from netlify/functions/api.mts instead; for local work with the database and
// blob storage use `npx netlify dev`.
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApp();
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'spa',
  });
  app.use(vite.middlewares);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DRUZHBA running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DRUZHBA server:', err);
  process.exit(1);
});
