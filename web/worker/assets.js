// Runs only for /assets/* (see run_worker_first in wrangler.jsonc); everything else is served as plain static files.
//
// Why: app files have hashed names, so a found file can be cached for a year. But right after a deploy, new files can
// return 404 for a minute while Cloudflare spreads them, and a 404 must never be cached like that: a browser would keep
// the 404 for a year and the page would stay broken. So: found -> cache for a year; anything else -> never cache.

export default {
  async fetch(request, env) {
    const res = await env.ASSETS.fetch(request);
    if (res.status === 304) return res;
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', res.ok ? 'public, max-age=31536000, immutable' : 'no-store');
    return out;
  },
};
