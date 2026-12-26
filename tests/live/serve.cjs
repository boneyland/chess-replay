// A static server for out/site that answers the way Render does with render.yaml's settings: `/` rewritten to the
// page and render.yaml's headers on every file (both read from it), and the right types.
//   node tests/live/serve.cjs [dir] [port]   (defaults: out/site, 8765)
const http = require('http'),
  fs = require('fs'),
  path = require('path');

const RH = require('../../render-headers.cjs');
// render.yaml's rewrite of `/`, and its `headers:` entries, all for every path (/*)
const PAGE = '/' + RH.page(),
  HEADERS = RH.headers();
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
};

// every request the servers here got, in order (board.cjs says from it whether a page load that hung reached the server)
const arrivals = [];

function serve(dir, port = 0) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    arrivals.push(`${req.method} ${req.url}`);
    let p;
    try {
      p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch (e) {
      res.writeHead(400);
      return res.end('bad request');
    }
    if (p === '/') p = PAGE; // render.yaml's rewrite
    const file = path.join(root, path.normalize(p));
    const head = { ...HEADERS };
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404, { ...head, 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, {
      ...head,
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Content-Length': fs.statSync(file).size,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
  // Idle keep-alive connections stay open (Node closes them after 5 s by default): in CI, WebKit's page load three
  // times (2026-11-20 and 21) never got the page's own HTML in 30 s ("still loading: … (document, 30 s)"), the
  // request sent on a connection the server was closing just then, which WebKit doesn't send again. close() ends them
  server.keepAliveTimeout = 0;
  return new Promise((ok) =>
    server.listen(port, '127.0.0.1', () =>
      ok({
        url: `http://127.0.0.1:${server.address().port}/`,
        close: () => {
          server.close();
          server.closeAllConnections();
        },
      }),
    ),
  );
}

if (require.main === module) {
  serve(process.argv[2] || path.join(__dirname, '..', '..', 'out', 'site'), +(process.argv[3] || 8765)).then((s) =>
    console.log('serving at ' + s.url),
  );
}
module.exports = { serve, arrivals };
