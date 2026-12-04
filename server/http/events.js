import crypto from 'node:crypto';
import { verifyToken } from '../auth/jwt.js';
import { corsHeadersFor } from './response.js';

const MAX_SSE_CLIENTS_PER_USER = 6;
const SSE_TICKET_TTL_MS = 60_000;
const MAX_ACTIVE_TICKETS = 2000;

export function createRealtimeHub() {
  const entriesByUser = new Map();
  const tickets = new Map();

  function pruneExpiredTickets(now = Date.now()) {
    for (const [key, entry] of tickets.entries()) {
      if (entry.expiresAt <= now) tickets.delete(key);
    }
  }

  function issueTicket(userId) {
    const now = Date.now();
    if (tickets.size >= MAX_ACTIVE_TICKETS) pruneExpiredTickets(now);
    if (tickets.size >= MAX_ACTIVE_TICKETS) {
      const oldest = tickets.keys().next().value;
      if (oldest) tickets.delete(oldest);
    }
    const ticket = crypto.randomBytes(24).toString('hex');
    tickets.set(ticket, { userId, expiresAt: now + SSE_TICKET_TTL_MS });
    return ticket;
  }

  function consumeTicket(ticket) {
    if (!ticket) return null;
    const entry = tickets.get(ticket);
    if (!entry) return null;
    tickets.delete(ticket);
    if (entry.expiresAt <= Date.now()) return null;
    return entry.userId;
  }

  function removeEntry(userId, entry) {
    const set = entriesByUser.get(userId);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) entriesByUser.delete(userId);
  }

  async function handleSse({ req, res, url, repo, config }) {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    let userId = null;

    if (bearerToken) {
      const payload = verifyToken(bearerToken, config.jwtSecret);
      userId = payload?.userId || null;
    } else {
      userId = consumeTicket(url.searchParams.get('ticket') || '');
    }
    if (!userId) return false;

    const user = await repo.findUserById(userId);
    if (!user || user.status !== 'active') return false;
    if (req.destroyed || res.writableEnded || res.destroyed) return false;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      ...corsHeadersFor(req, config)
    });

    let set = entriesByUser.get(user.id);
    if (!set) {
      set = new Set();
      entriesByUser.set(user.id, set);
    }

    let cleaned = false;
    let keepAlive = null;
    const entry = {
      res,
      cleanup: () => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(keepAlive);
        removeEntry(user.id, entry);
        req.off?.('close', entry.cleanup);
        req.off?.('error', entry.cleanup);
        res.off?.('close', entry.cleanup);
        res.off?.('error', entry.cleanup);
        try {
          if (!res.writableEnded && !res.destroyed) res.end();
        } catch {
          // Ignore closed socket
        }
      }
    };

    req.on('close', entry.cleanup);
    req.on('error', entry.cleanup);
    res.on('close', entry.cleanup);
    res.on('error', entry.cleanup);

    try {
      res.write(': connected\n\n');
    } catch {
      entry.cleanup();
      return true;
    }

    while (set.size >= MAX_SSE_CLIENTS_PER_USER) {
      const oldestEntry = set.values().next().value;
      if (!oldestEntry) break;
      oldestEntry.cleanup();
    }

    set.add(entry);
    keepAlive = setInterval(() => {
      if (cleaned || res.writableEnded || res.destroyed) {
        entry.cleanup();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        entry.cleanup();
      }
    }, 25_000);
    keepAlive.unref?.();

    return true;
  }

  function emitSync(userId, kind = 'profile') {
    const set = entriesByUser.get(userId);
    if (!set?.size) return;
    const payload = `event: sync\ndata: ${JSON.stringify({ kind, ts: Date.now() })}\n\n`;
    for (const entry of [...set]) {
      const { res, cleanup } = entry;
      if (res.writableEnded || res.destroyed) {
        cleanup();
        continue;
      }
      try {
        res.write(payload);
      } catch {
        cleanup();
      }
    }
  }

  function closeAll() {
    for (const set of entriesByUser.values()) {
      for (const entry of [...set]) {
        entry.cleanup();
      }
    }
    entriesByUser.clear();
    tickets.clear();
  }

  return { issueTicket, handleSse, emitSync, closeAll };
}
