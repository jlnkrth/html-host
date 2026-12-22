// Admin tasks on the server, without the admin password. Run inside the container:
//   docker compose exec -T app node src/admin-cli.mjs <command> …
//
//   client-password <client> [--replace]   set a generated client password (never printed;
//                                          teammates read it at /upload/clients/<client>/password)
//   details <slug> [--client C] [--title T] [--date YYYY-MM-DD] [--type T] [--redirect-to S]
//                                          set report details; "" clears one; no flags shows them
//
// It starts the host's own app in this process with a one-time admin password and calls the
// admin routes, so every check the API makes (active client, redirect rules, locks) applies.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { buildApp } from './app.mjs';
import { hashPassword } from './auth.mjs';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i

/** A readable random password: four groups of five, about 99 bits. */
export function generatePassword() {
  const bytes = randomBytes(20);
  const chars = [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]);
  return [0, 5, 10, 15].map((at) => chars.slice(at, at + 5).join('')).join('-');
}

function parseFlags(args) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith('--')) {
      const name = args[i].slice(2);
      if (name === 'replace') flags.replace = true;
      else {
        if (i + 1 >= args.length) throw new Error(`--${name} needs a value`);
        flags[name] = args[i + 1];
        i += 1;
      }
    } else rest.push(args[i]);
  }
  return { flags, rest };
}

const DETAIL_FLAGS = { client: 'clientSlug', title: 'title', date: 'reportDate', type: 'reportType', 'redirect-to': 'redirectTo' };

/**
 * Run one admin command. `options` are buildApp's (storageDir, sessionSecret, clientsFile, …)
 * without the admin password. Returns the lines to print; throws with the host's message on failure.
 */
export async function runAdminCommand(argv, options) {
  const [command, ...args] = argv;
  const { flags, rest } = parseFlags(args);
  const adminPassword = generatePassword();
  const app = await buildApp({ ...options, adminPasswordHash: await hashPassword(adminPassword), logger: false });
  const admin = { 'x-admin-password': adminPassword };
  const call = async (method, url, payload) => {
    const res = await app.inject({ method, url, headers: admin, payload });
    const body = res.json();
    if (res.statusCode >= 400) throw new Error(`${res.statusCode} ${body.error}: ${body.message}`);
    return body;
  };
  try {
    if (command === 'client-password') {
      const [client] = rest;
      if (!client) throw new Error('usage: client-password <client> [--replace]');
      const current = await app.inject({ method: 'GET', url: `/reports/_clients/${encodeURIComponent(client)}/index.json` });
      if (current.statusCode === 401 && !flags.replace) {
        return [`${client} already has a client password. Pass --replace to change it (that signs its viewers out).`];
      }
      const set = await call('POST', `/upload/api/clients/${encodeURIComponent(client)}/password`, { password: generatePassword() });
      return [`${set.clientSlug}: client password ${current.statusCode === 401 ? 'replaced' : 'set'} (not shown here).`,
        `Teammates read it at /upload/clients/${set.clientSlug}/password.`];
    }
    if (command === 'details') {
      const [slug] = rest;
      if (!slug) throw new Error('usage: details <slug> [--client C] [--title T] [--date YYYY-MM-DD] [--type T] [--redirect-to S]');
      const payload = {};
      for (const [flag, field] of Object.entries(DETAIL_FLAGS)) if (flags[flag] !== undefined) payload[field] = flags[flag];
      const unknown = Object.keys(flags).filter((flag) => !(flag in DETAIL_FLAGS));
      if (unknown.length) throw new Error(`unknown flag: --${unknown[0]}`);
      const result = await call('POST', `/upload/api/reports/${encodeURIComponent(slug)}/details`, payload);
      return [JSON.stringify(result)];
    }
    throw new Error('commands: client-password <client> [--replace] | details <slug> [flags]');
  } finally {
    await app.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const required = (name) => {
    if (!process.env[name]) throw new Error(`${name} is required.`);
    return process.env[name];
  };
  try {
    const lines = await runAdminCommand(process.argv.slice(2), {
      storageDir: process.env.STORAGE_DIR ?? '/data',
      uploadPasswordHash: required('UPLOAD_PASSWORD_HASH'),
      sessionSecret: required('SESSION_SECRET'),
      publicOrigin: required('PUBLIC_ORIGIN'),
      clientsFile: process.env.CLIENTS_FILE || null,
      secureCookies: true,
    });
    for (const line of lines) console.log(line);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
