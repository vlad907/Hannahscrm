// A very small Express-compatible router, just enough for server/routes.js:
// app.get/post/put/delete(path, handler), app.use(prefix, middleware), and the req/res
// methods those handlers call. Layers run in registration order, like Express.

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    ended: false,
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[k] = String(v); return this; },
    set(a, b) {
      if (typeof a === 'object') for (const [k, v] of Object.entries(a)) this.headers[k] = String(v);
      else this.headers[a] = String(b);
      return this;
    },
    type(t) { this.headers['Content-Type'] = t === 'html' ? 'text/html; charset=utf-8' : t; return this; },
    json(obj) {
      this.headers['Content-Type'] = 'application/json; charset=utf-8';
      this.body = JSON.stringify(obj);
      this.ended = true;
      return this;
    },
    send(body) {
      if (typeof body === 'string') this.headers['Content-Type'] ??= 'text/html; charset=utf-8';
      this.body = typeof body === 'string' ? body : new Uint8Array(body); // Buffer -> plain bytes
      this.ended = true;
      return this;
    },
    redirect(code, url) {
      if (url === undefined) [code, url] = [302, code];
      this.statusCode = code;
      this.headers.Location = url;
      this.ended = true;
      return this;
    },
  };
}

export function createRouter() {
  const layers = [];
  const route = (method) => (path, ...handlers) => {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
    layers.push({ method, re, keys, fn: handlers[handlers.length - 1] });
  };
  return {
    get: route('GET'),
    post: route('POST'),
    put: route('PUT'),
    delete: route('DELETE'),
    use(prefix, fn) { layers.push({ prefix, fn }); },

    // req: { method, path, query, body, headers, ip, secure, origin }
    async handle(req) {
      const res = makeRes();
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      try {
        for (const layer of layers) {
          if (layer.prefix !== undefined) {
            if (req.path !== layer.prefix && !req.path.startsWith(layer.prefix + '/')) continue;
            let passed = false;
            await layer.fn(req, res, () => { passed = true; });
            if (!passed) break;
            continue;
          }
          if (layer.method !== method) continue;
          const m = req.path.match(layer.re);
          if (!m) continue;
          req.params = Object.fromEntries(layer.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
          await layer.fn(req, res);
          break;
        }
        if (!res.ended) res.status(404).json({ error: 'Not found' });
      } catch (e) {
        console.error(JSON.stringify({ message: 'request failed', path: req.path, error: String(e?.stack || e) }));
        res.status(e.status || 500).json({ error: e.message || 'Server error' });
      }
      return { status: res.statusCode, headers: res.headers, body: res.body };
    },
  };
}
