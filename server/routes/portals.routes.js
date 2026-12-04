import { readJsonBody, sendJson } from '../http/response.js';
import { getClientIp } from '../http/rate-limit.js';
import { newId } from '../auth/password.js';

export async function handlePortalsRoutes({ req, res, pathname, repo, config, telemetryLimiter }) {
  if (req.method === 'GET' && pathname === '/api/portals/config') {
    sendJson(req, res, 200, { portals: await repo.getPortalConfigs() }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/portals/telemetry') {
    telemetryLimiter.consume(`telemetry:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    await repo.addTelemetryAlert({
      id: newId('alrt'),
      portal: String(body.portal || 'unknown').slice(0, 60),
      issue: String(body.issue || 'selector_not_found').slice(0, 120),
      url: String(body.url || '').slice(0, 500),
      createdAt: new Date().toISOString()
    });
    sendJson(req, res, 200, { ok: true }, config);
    return true;
  }

  return false;
}
