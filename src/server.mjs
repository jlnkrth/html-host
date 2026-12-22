import { buildApp } from './app.mjs';
import { teamSsoConfigFromEnv } from './team-sso.mjs';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

const publicOrigin = new URL(required('PUBLIC_ORIGIN')).origin;

const app = await buildApp({
  storageDir: process.env.STORAGE_DIR ?? '/data',
  uploadPasswordHash: required('UPLOAD_PASSWORD_HASH'),
  adminPasswordHash: required('ADMIN_PASSWORD_HASH'),
  sessionSecret: required('SESSION_SECRET'),
  publicOrigin,
  // Optional JSON file with the clients reports can be filed under.
  clientsFile: process.env.CLIENTS_FILE || null,
  // "Sign in with Google" for teammates — off unless GOOGLE_OAUTH_CLIENT_ID,
  // GOOGLE_OAUTH_CLIENT_SECRET and TEAM_SSO_SESSION_SECRET are all set.
  teamSso: teamSsoConfigFromEnv(process.env),
  // Secure cookies need HTTPS; plain http://localhost keeps working for development.
  secureCookies: publicOrigin.startsWith('https://'),
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers.x-csrf-token',
      'req.headers.x-owner-key',
      'req.headers.x-upload-password',
      'req.headers.x-admin-password',
      'res.headers.set-cookie',
    ],
  },
});

const port = Number(process.env.PORT ?? 3000);
await app.listen({ host: '0.0.0.0', port });

async function shutdown(signal) {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
