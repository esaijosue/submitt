import { MESSAGES } from '../constants/messages.es.js';
import { getRuntimeConfig } from '../config.js';
import { createPostgresRepo } from './postgres-repo.js';
import { createLocalJsonRepo } from './json-repo.js';

let repoPromise = null;

export async function getRepo(config = getRuntimeConfig()) {
  if (repoPromise) return repoPromise;
  if (config.databaseUrl) {
    repoPromise = createPostgresRepo(config);
  } else {
    if (config.isProd) {
      throw new Error(MESSAGES.server.databaseUrlRequired);
    }
    repoPromise = createLocalJsonRepo(config);
  }
  return repoPromise;
}
