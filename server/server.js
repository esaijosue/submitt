import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamily?.(false);
import { getRuntimeConfig } from './config.js';
import { getRepo } from './db/index.js';
import { MESSAGES } from './constants/messages.es.js';
import { httpError } from './http/errors.js';
import { corsHeadersFor, handleRouteError, sendJson } from './http/response.js';
import { createRateLimiter } from './http/rate-limit.js';
import { serveErrorHtml, serveStaticAsset } from './http/static.js';
import { createRealtimeHub } from './http/events.js';
import { handleAuthRoutes } from './routes/auth.routes.js';
import { handleProfileRoutes } from './routes/profile.routes.js';
import { handleApplyRoutes } from './routes/apply.routes.js';
import { handleBillingRoutes } from './routes/billing.routes.js';
import { handlePortalsRoutes } from './routes/portals.routes.js';
import { handleAdminRoutes } from './routes/admin.routes.js';
import { handleMarketingRoutes } from './routes/marketing.routes.js';
import { handleGrowthRoutes } from './routes/growth.routes.js';
import { startMarketingScheduler } from './marketing/scheduler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATIC_MOUNTS = [
  { prefix: '/vendor/pdfjs/', dir: path.resolve(__dirname, '../node_modules/pdfjs-dist/build') },
  { prefix: '/public/', dir: path.resolve(__dirname, '../public') },
  { prefix: '/', dir: path.resolve(__dirname, '../web') }
];

export async function createAppServer() {
  const config = getRuntimeConfig();
  const repo = await getRepo(config);

  const authLimiter = createRateLimiter({ maxRequests: config.rateLimits.authPerMinute, windowMs: 60_000 });
  const registerDailyLimiter = createRateLimiter({ maxRequests: config.rateLimits.registerDailyPerIp, windowMs: 86_400_000 });
  const cvLimiter = createRateLimiter({ maxRequests: config.rateLimits.cvUploadPerHour, windowMs: 3_600_000 });
  const applyLimiter = createRateLimiter({ maxRequests: config.rateLimits.applyPerMinute, windowMs: 60_000 });
  const checkoutLimiter = createRateLimiter({ maxRequests: config.rateLimits.checkoutPerMinute, windowMs: 60_000 });
  const telemetryLimiter = createRateLimiter({ maxRequests: config.rateLimits.telemetryPerMinute, windowMs: 60_000 });
  const realtime = createRealtimeHub();

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeadersFor(req, config));
        res.end();
        return;
      }

      let url;
      try {
        url = new URL(req.url || '/', 'http://localhost');
      } catch {
        throw httpError.badRequest(MESSAGES.server.invalidRequestUrl);
      }
      const pathname = url.pathname;

      if (!pathname.startsWith('/api/')) {
        await serveStaticAsset(req, res, pathname, STATIC_MOUNTS, config);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/health') {
        const settings = await repo.getSettings();
        sendJson(req, res, 200, {
          ok: true,
          dbEngine: repo.engine,
          llmProvider: settings.llm.provider,
          llmModel: settings.llm.model
        }, config);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/events/ticket') {
        const { getAuthUser } = await import('./auth/jwt.js');
        const user = await getAuthUser(req, repo, config.jwtSecret);
        if (!user) throw httpError.unauthorized();
        telemetryLimiter.consume(`sse-ticket:${user.id}`);
        sendJson(req, res, 200, { ticket: realtime.issueTicket(user.id) }, config);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/events') {
        const handled = await realtime.handleSse({ req, res, url, repo, config });
        if (!handled) throw httpError.unauthorized();
        return;
      }

      const routeCtx = {
        req,
        res,
        pathname,
        repo,
        config,
        realtime,
        authLimiter,
        registerDailyLimiter,
        cvLimiter,
        applyLimiter,
        checkoutLimiter,
        telemetryLimiter
      };
      const handlers = [
        handleAuthRoutes,
        handleProfileRoutes,
        handleApplyRoutes,
        handleBillingRoutes,
        handlePortalsRoutes,
        handleMarketingRoutes,
        handleGrowthRoutes,
        handleAdminRoutes
      ];

      for (const handler of handlers) {
        if (await handler(routeCtx)) return;
      }

      throw httpError.notFound(MESSAGES.server.routeNotFound);
    } catch (err) {
      if (!res.headersSent && req.url && !req.url.startsWith('/api/') && (!err?.status || err.status >= 500)) {
        console.error('[submitt:page-error]', req.method, req.url, err);
        await serveErrorHtml(res, err?.status || 500, STATIC_MOUNTS, config).catch(() => {});
        return;
      }
      handleRouteError(req, res, err, config);
    }
  });

  const marketingScheduler = startMarketingScheduler({ repo, config });
  server.repo = repo;
  server.realtime = realtime;
  server.on('close', () => {
    marketingScheduler.stop();
    realtime.closeAll();
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = getRuntimeConfig();
  const server = await createAppServer();
  server.listen(config.port, () => {
    console.log(`Submitt activo en http://localhost:${config.port} (env=${process.env.NODE_ENV || 'development'})`);
  });

  const shutdown = () => {
    const forceTimer = setTimeout(() => process.exit(1), 5000);
    forceTimer.unref();
    server.realtime?.closeAll?.();
    server.closeIdleConnections?.();
    server.close(async () => {
      await server.repo?.close?.().catch(() => {});
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
