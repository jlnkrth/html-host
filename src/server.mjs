import { buildApp } from './app.mjs';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

const app = await buildApp({
  storageDir: process.env.STORAGE_DIR ?? '/data',
  adminOrigin: required('ADMIN_ORIGIN'),
  contentOrigin: required('CONTENT_ORIGIN'),
  adminPasswordHash: required('ADMIN_PASSWORD_HASH'),
  uploaderPasswordHash: process.env.UPLOADER_PASSWORD_HASH || null,
  sessionSecret: required('SESSION_SECRET'),
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers.x-csrf-token',
      'res.headers.set-cookie',
    ],
  },
});

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}
await app.listen({ host: '0.0.0.0', port });

async function shutdown(signal) {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
