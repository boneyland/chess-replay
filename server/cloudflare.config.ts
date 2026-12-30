// The room server's two deployments (see docs/spec/online-play.md): `production` for the site, `preview` shared by the
// PR previews; `cf dev` runs a local one. A Worker of another name has rooms of its own.
import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './worker.js' with { type: 'cf-worker' };

export default defineConfig(({ mode }) => {
  const rule = mode === 'production' ? 'live' : mode === 'preview' ? 'test' : 'local';
  return {
    worker: {
      name: rule === 'live' ? 'chess-replay-rooms' : 'chess-replay-rooms-test',
      compatibilityDate: '2026-12-01',
      entrypoint,
      env: { ORIGINS: bindings.text(rule), VERSION: bindings.text(process.env.SERVER_VERSION || 'dev') },
      // no logs: a request's address holds its room's code
      observability: { enabled: false },
      exports: { Room: exports.durableObject({ storage: 'sqlite' }) },
    },
  };
});
