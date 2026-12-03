import { verifyToken } from '../auth/jwt.js';
import { corsHeadersFor } from './response.js';

export function createRealtimeHub() {
  const clientsByUser = new Map();

  function removeClient(userId, res) {
    const set = clientsByUser.get(userId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) clientsByUser.delete(userId);
  }

  async function handleSse({ req, res, url, repo, config }) {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = bearerToken || url.searchParams.get('token') || '';
    const payload = verifyToken(token, config.jwtSecret);
    if (!payload?.userId) return false;

    const user = await repo.findUserById(payload.userId);
    if (!user || user.status !== 'active') return false;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      ...corsHeadersFor(req, config)
    });
    res.write(': connected\n\n');

    let set = clientsByUser.get(user.id);
    if (!set) {
      set = new Set();
      clientsByUser.set(user.id, set);
    }
    set.add(res);

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 25_000);
    keepAlive.unref?.();

    const cleanup = () => {
      clearInterval(keepAlive);
      removeClient(user.id, res);
    };
    req.on('close', cleanup);
    req.on('error', cleanup);
    return true;
  }

  function emitSync(userId, kind = 'profile') {
    const set = clientsByUser.get(userId);
    if (!set?.size) return;
    const payload = `event: sync\ndata: ${JSON.stringify({ kind, ts: Date.now() })}\n\n`;
    for (const res of [...set]) {
      if (res.writableEnded) {
        removeClient(userId, res);
        continue;
      }
      try {
        res.write(payload);
      } catch {
        removeClient(userId, res);
      }
    }
  }

  function closeAll() {
    for (const set of clientsByUser.values()) {
      for (const res of set) {
        try {
          res.end();
        } catch {
          // Ignore closed socket
        }
      }
    }
    clientsByUser.clear();
  }

  return { handleSse, emitSync, closeAll };
}
