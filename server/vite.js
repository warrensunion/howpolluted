// Mounts server/handlers/<name>.js at /api/<name> in `vite dev` and
// `vite preview`, so the app runs locally exactly as on Vercel. Handlers are
// imported per request through Vite's SSR loader in dev, so editing one does
// not need a restart.
import { loadEnv } from 'vite';
import { toNode } from './http.js';

const ROUTES = ['terrain', 'estimate', 'light', 'explain'];

export function apiPlugin() {
  let server;
  const mount = (middlewares, load) => {
    middlewares.use(async (req, res, next) => {
      const m = /^\/api\/([a-z]+)(?:\?|$)/.exec(req.url || '');
      if (!m || !ROUTES.includes(m[1])) return next();
      const mod = await load(m[1]);
      return toNode(mod.default)(req, res);
    });
  };
  return {
    name: 'howpolluted-api',
    config(_, { mode }) {
      Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
    },
    configureServer(s) {
      server = s;
      mount(s.middlewares, (name) => server.ssrLoadModule(`/server/handlers/${name}.js`));
    },
    configurePreviewServer(s) {
      mount(s.middlewares, (name) => import(new URL(`./handlers/${name}.js`, import.meta.url)));
    },
  };
}
