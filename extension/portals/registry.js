import { computrabajoModule } from './computrabajo.js';
import { bumeranModule } from './bumeran.js';

const PORTAL_MODULES = [
  computrabajoModule,
  bumeranModule
];

export function resolvePortalModule(hostname) {
  return PORTAL_MODULES.find((mod) => mod.matchesHost(hostname)) || null;
}
