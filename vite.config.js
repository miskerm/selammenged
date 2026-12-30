import { defineConfig, loadEnv } from 'vite';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => {
  // The API handlers use process.env, so make the same local .env files
  // available to them that Vite loads for the frontend.
  const localEnv = loadEnv(mode, projectRoot, '');
  for (const [key, value] of Object.entries(localEnv)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  if (mode === 'development') {
    process.env.LOCAL_DEV_SERVER = '1';
    const hasTursoCredentials = process.env.TURSO_URL
      && process.env.TURSO_URL !== 'libsql://your-database.turso.io'
      && process.env.TURSO_TOKEN
      && process.env.TURSO_TOKEN !== 'your-turso-auth-token';
    if (!hasTursoCredentials) {
      process.env.TURSO_URL = 'file:./local-dev.db';
      delete process.env.TURSO_TOKEN;
    }
    if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    if (!process.env.R2_ACCOUNT_ID || process.env.R2_ACCOUNT_ID === 'your-r2-account-id') {
      process.env.LOCAL_FILE_STORAGE = '1';
      process.env.R2_PUBLIC_URL = 'http://localhost:5173/uploads';
      console.info('[dev] Using local SQLite and local photo storage.');
    }
  }

  return {
    plugins: [
      {
        name: 'local-api-and-admin-routing',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            const url = new URL(req.url || '/', 'http://localhost');

            const apiFiles = {
              '/api/admin/login': 'api/admin/login.js',
              '/api/admin/logout': 'api/admin/logout.js',
              '/api/telegram/webhook': 'api/telegram/webhook.js',
              '/api/cars': 'api/cars/index.js',
              '/api/leads': 'api/leads.js',
              '/api/health': 'api/health.js',
            };
            let apiFile = apiFiles[url.pathname];
            if (!apiFile && /^\/api\/cars\/[^/]+$/.test(url.pathname)) {
              apiFile = 'api/cars/[id].js';
            }

            if (apiFile) {
              req.query = Object.fromEntries(url.searchParams.entries());
              try {
                const { default: handler } = await import(pathToFileURL(resolve(projectRoot, apiFile)).href);
                await handler(req, res);
              } catch (error) {
                console.error(`[dev-api] ${req.method} ${url.pathname}`, error);
                if (!res.headersSent) {
                  res.statusCode = 500;
                  res.setHeader('content-type', 'application/json; charset=utf-8');
                  res.end(JSON.stringify({ error: error.message || 'Local API error.' }));
                }
              }
              return;
            }

            if (url.pathname === '/admin' || url.pathname === '/admin/') {
              console.log(`[${new Date().toLocaleString()}] Someone visited /admin`);
              try {
                const html = await readFile(resolve(projectRoot, 'admin.html'), 'utf8');
                res.statusCode = 200;
                res.setHeader('content-type', 'text/html; charset=utf-8');
                res.end(html);
              } catch (error) {
                next(error);
              }
              return;
            }

            next();
          });
        },
      },
    ],
    server: { port: 5173, open: false },
    build: {
      rollupOptions: {
        input: {
          index: resolve(projectRoot, 'index.html'),
          admin: resolve(projectRoot, 'admin.html'),
        },
      },
    },
  };
});
