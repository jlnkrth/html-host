import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  access,
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';

import {
  appError,
  normalizePackagePath,
  normalizeClientSlug,
  normalizeSlug,
} from './validation.mjs';

const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.htm', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.csv', 'text/csv; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.svg', 'image/svg+xml'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
  ['.pdf', 'application/pdf'],
  ['.mp3', 'audio/mpeg'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
]);

export function contentTypeForPath(path) {
  return CONTENT_TYPES.get(extname(path).toLowerCase()) ?? 'application/octet-stream';
}

export function shouldServeInline(path) {
  return CONTENT_TYPES.has(extname(path).toLowerCase());
}

/** Strip secrets before metadata leaves the store; flag whether a viewer password can be shown. */
/** Where a package is published. Reports live under /reports/, guides under /guides/. */
export const PACKAGE_KINDS = new Set(['report', 'guide']);

export function packageKind(metadata) {
  return metadata?.kind === 'guide' ? 'guide' : 'report';
}

export function publicBase(metadata) {
  return packageKind(metadata) === 'guide' ? 'guides' : 'reports';
}

export function publicPath(metadata) {
  return `/${publicBase(metadata)}/${encodeURIComponent(metadata.slug)}/`;
}

function publicMetadata(metadata) {
  const {
    passwordHash: _passwordHash,
    encryptedPassword: _encryptedPassword,
    ownerKeyHash: _ownerKeyHash,
    ...safe
  } = metadata;
  return { ...safe, passwordStored: Boolean(metadata.encryptedPassword) };
}

/**
 * Whether team Google sign-in may open this report (when it is protected).
 * Absent means yes; anything other than a clear "yes" — e.g. a hand-edited
 * `"team_sso": "false"` — keeps the report password-only.
 */
export function teamSsoAllowed(metadata) {
  const value = metadata?.team_sso;
  if (value === undefined || value === null || value === true) return true;
  return typeof value === 'string' && /^(true|1|yes|on)$/i.test(value.trim());
}

/** Hash an owner key for storage / comparison. Keys are random secrets. */
export function hashOwnerKey(ownerKey) {
  if (typeof ownerKey !== 'string' || !ownerKey) return null;
  return createHash('sha256').update(ownerKey).digest('hex');
}

/** Constant-time check that `ownerKey` owns `metadata`. Legacy reports own nothing. */
export function ownsReport(metadata, ownerKey) {
  const expected = metadata?.ownerKeyHash;
  const actual = hashOwnerKey(ownerKey);
  if (typeof expected !== 'string' || !expected || !actual) return false;
  const left = Buffer.from(expected, 'hex');
  const right = Buffer.from(actual, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Report details shown to clients: title, the report's date, its type, and the client it belongs to. */
// redirectTo: the slug of the report that replaced this one (set by an owner or an admin).
// audience: "internal" or "external", for the /upload filter only; without one the
// list derives it (an upload with a client is external). It gates nothing.
export const DETAIL_KEYS = ['title', 'reportDate', 'reportType', 'redirectTo', 'audience'];

/** The archive's order: newest report date first, then the newest upload; undated last. */
export function compareClientReports(left, right) {
  return String(right.reportDate ?? '').localeCompare(String(left.reportDate ?? ''))
    || String(right.createdAt ?? '').localeCompare(String(left.createdAt ?? ''));
}

/**
 * Merge detail changes onto metadata. `undefined` keeps a value, `null` clears
 * it, anything else sets it. The client moves with `clientAssignedAt`.
 */
function applyDetails(target, details = {}, previous = {}, timestamp = new Date().toISOString()) {
  for (const key of DETAIL_KEYS) {
    const next = details[key] === undefined ? previous[key] : details[key];
    if (next === undefined || next === null) delete target[key];
    else target[key] = next;
  }
  if (details.clientSlug !== undefined) {
    const nextClient = details.clientSlug || null;
    target.clientSlug = nextClient;
    target.clientAssignedAt = nextClient === (previous.clientSlug ?? null)
      ? previous.clientAssignedAt ?? timestamp
      : timestamp;
  } else if (previous.clientSlug !== undefined) {
    target.clientSlug = previous.clientSlug;
    target.clientAssignedAt = previous.clientAssignedAt;
  }
  return target;
}

function normalizeFiles(files) {
  const normalizedFiles = files.map((file) => ({
    path: normalizePackagePath(file.path),
    content: Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content),
  }));
  if (!normalizedFiles.length) {
    throw appError('FILE_REQUIRED', 'Choose at least one file.');
  }
  const paths = new Set();
  for (const file of normalizedFiles) {
    const key = file.path.toLowerCase();
    if (paths.has(key)) {
      throw appError('DUPLICATE_FILE_PATH', `Duplicate file path: ${file.path}.`);
    }
    paths.add(key);
  }
  // The entry is what /reports/<slug>/ opens: index.html, else the first HTML
  // page, else a standalone PDF or CSV (so a single document can be hosted).
  const sortedPaths = (pattern) => normalizedFiles
    .filter((file) => pattern.test(file.path))
    .map((file) => file.path)
    .sort();
  const htmlFiles = sortedPaths(/\.html?$/i);
  const documentFiles = sortedPaths(/\.(pdf|csv)$/i);
  if (!htmlFiles.length && !documentFiles.length) {
    throw appError('ENTRY_REQUIRED', 'The upload needs an HTML page, a PDF, or a CSV file.');
  }
  const entryPath = paths.has('index.html')
    ? normalizedFiles.find((file) => file.path.toLowerCase() === 'index.html').path
    : htmlFiles[0] ?? documentFiles[0];
  return { normalizedFiles, entryPath };
}

export class ReportStore {
  constructor(root) {
    this.root = root;
    this.reportsRoot = join(root, 'reports');
    this.clientsRoot = join(root, 'clients');
    this.sharedRoot = join(root, 'shared');
    this.tempRoot = join(root, '.tmp');
    this.auditPath = join(root, 'audit.jsonl');
    this.slugLocks = new Map();
    this.auditTail = Promise.resolve();
  }

  async init() {
    await mkdir(this.reportsRoot, { recursive: true, mode: 0o700 });
    await mkdir(this.clientsRoot, { recursive: true, mode: 0o700 });
    await mkdir(this.sharedRoot, { recursive: true, mode: 0o700 });
    await mkdir(this.tempRoot, { recursive: true, mode: 0o700 });
  }

  async #withSlugLock(slug, operation) {
    const previous = this.slugLocks.get(slug) ?? Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    this.slugLocks.set(slug, current);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.slugLocks.get(slug) === current) this.slugLocks.delete(slug);
    }
  }

  async #appendAudit(event) {
    const line = `${JSON.stringify(event)}\n`;
    const operation = this.auditTail
      .catch(() => {})
      .then(() => appendFile(this.auditPath, line, {
        encoding: 'utf8',
        mode: 0o600,
      }));
    this.auditTail = operation;
    await operation;
  }

  /**
   * Write a package version into a fresh temp directory. Returns the temp
   * directory and the file-derived metadata fields; the caller composes the
   * final metadata.json and moves the directory into place.
   */
  async #stageVersion(slug, versionId, normalizedFiles) {
    const tempDirectory = join(this.tempRoot, `${slug}-${versionId}`);
    const siteDirectory = join(tempDirectory, 'site');
    try {
      await mkdir(siteDirectory, { recursive: true, mode: 0o700 });
      const manifest = [];
      const packageHash = createHash('sha256');
      let totalBytes = 0;
      for (const file of normalizedFiles) {
        const destination = join(siteDirectory, ...file.path.split('/'));
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        await writeFile(destination, file.content, { mode: 0o600, flag: 'wx' });
        const sha256 = createHash('sha256').update(file.content).digest('hex');
        totalBytes += file.content.length;
        packageHash.update(file.path).update('\0').update(file.content);
        manifest.push({
          path: file.path,
          size: file.content.length,
          sha256,
          contentType: contentTypeForPath(file.path),
        });
      }
      manifest.sort((left, right) => left.path.localeCompare(right.path));
      return {
        tempDirectory,
        size: totalBytes,
        fileCount: manifest.length,
        sha256: packageHash.digest('hex'),
        files: manifest,
      };
    } catch (error) {
      // A partial package must never linger on the data volume.
      await rm(tempDirectory, { recursive: true, force: true });
      throw error;
    }
  }

  async #writeMetadata(directory, metadata) {
    await writeFile(
      join(directory, 'metadata.json'),
      `${JSON.stringify(metadata, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600, flag: 'wx' },
    );
  }

  /** Append a non-package event (e.g. a team sign-in) to the audit timeline. */
  async recordEvent(event) {
    await this.#appendAudit({ timestamp: new Date().toISOString(), ...event });
  }

  async publish({
    slug: rawSlug,
    files,
    passwordHash = null,
    ownerKeyHash = null,
    encryptedPassword = null,
    kind = 'report',
    teamSso = true,
    details = {},
  }) {
    const slug = normalizeSlug(rawSlug);
    if (!PACKAGE_KINDS.has(kind)) throw appError('INVALID_KIND', 'Kind must be "report" or "guide".');
    return this.#withSlugLock(slug, async () => {
      const { normalizedFiles, entryPath } = normalizeFiles(files);

      const finalDirectory = join(this.reportsRoot, slug);
      try {
        await access(finalDirectory);
        throw appError('SLUG_EXISTS', 'That slug is already in use.', 409);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }

      const versionId = randomUUID();
      const staged = await this.#stageVersion(slug, versionId, normalizedFiles);
      let published = false;
      try {
        const createdAt = new Date().toISOString();
        const metadata = {
          slug,
          kind,
          versionId,
          createdAt,
          size: staged.size,
          fileCount: staged.fileCount,
          sha256: staged.sha256,
          entryPath,
          protected: Boolean(passwordHash),
          passwordHash,
          ownerKeyHash: ownerKeyHash || null,
          // Viewer password, encrypted with the session secret so uploaders can
          // reveal it later. Null for reports published before this existed.
          encryptedPassword: passwordHash ? encryptedPassword : null,
          // Team Google sign-in also opens this report when it is protected.
          // Reports without the field behave as true.
          team_sso: teamSso !== false,
          files: staged.files,
        };
        applyDetails(metadata, details, {}, createdAt);
        if (metadata.clientSlug === null) {
          delete metadata.clientSlug;
          delete metadata.clientAssignedAt;
        }
        await this.#writeMetadata(staged.tempDirectory, metadata);
        try {
          await rename(staged.tempDirectory, finalDirectory);
          published = true;
        } catch (error) {
          if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') {
            throw appError('SLUG_EXISTS', 'That slug is already in use.', 409);
          }
          throw error;
        }
        try {
          await this.#appendAudit({
            timestamp: createdAt,
            action: 'publish',
            actor: 'uploader',
            slug,
            kind,
            versionId,
            fileCount: staged.fileCount,
            bytes: staged.size,
          });
        } catch (error) {
          await rm(finalDirectory, { recursive: true, force: true });
          published = false;
          throw error;
        }
        return metadata;
      } finally {
        if (!published) {
          await rm(staged.tempDirectory, { recursive: true, force: true });
        }
      }
    });
  }

  /**
   * Replace an existing package in place. Keeps slug, createdAt, owner, and
   * client assignment; issues a new versionId (which invalidates viewer
   * password cookies). `passwordHash === undefined` keeps the current
   * protection, `null` removes it, a string sets a new one; `encryptedPassword`
   * follows the same convention and travels with it. `kind` moves the
   * package between /reports/ and /guides/; `undefined` keeps it where it is.
   * `teamSso === undefined` keeps the package's team sign-in setting.
   * `authorize` runs under the slug lock against the current metadata and may
   * throw; an `audit` object it returns is added to the replace's audit event.
   */
  async replace({
    slug: rawSlug,
    files,
    passwordHash = undefined,
    encryptedPassword = undefined,
    kind = undefined,
    teamSso = undefined,
    details = {},
    actor = 'uploader',
    authorize = null,
  }) {
    const slug = normalizeSlug(rawSlug);
    if (kind !== undefined && !PACKAGE_KINDS.has(kind)) {
      throw appError('INVALID_KIND', 'Kind must be "report" or "guide".');
    }
    return this.#withSlugLock(slug, async () => {
      const previous = await this.readMetadata(slug);
      const grant = typeof authorize === 'function' ? await authorize(previous) : null;
      if (String(previous.versionId).startsWith('legacy-')) {
        throw appError(
          'LEGACY_REPORT',
          'This report predates versioning. Delete it and publish again.',
          409,
        );
      }
      const { normalizedFiles, entryPath } = normalizeFiles(files);

      const finalDirectory = join(this.reportsRoot, slug);
      const versionId = randomUUID();
      const staged = await this.#stageVersion(slug, versionId, normalizedFiles);
      const retiredDirectory = join(this.tempRoot, `replaced-${slug}-${previous.versionId}`);
      let swapped = false;
      let committed = false;
      try {
        const nextPasswordHash = passwordHash === undefined
          ? previous.passwordHash ?? null
          : passwordHash;
        // The stored (reveal-able) password travels with the hash: kept when
        // the password is unchanged, replaced with it, cleared with it.
        const nextEncryptedPassword = passwordHash === undefined
          ? previous.encryptedPassword ?? null
          : (passwordHash ? encryptedPassword ?? null : null);
        const updatedAt = new Date().toISOString();
        const metadata = {
          slug,
          kind: kind ?? packageKind(previous),
          versionId,
          createdAt: previous.createdAt,
          updatedAt,
          previousVersionId: previous.versionId,
          size: staged.size,
          fileCount: staged.fileCount,
          sha256: staged.sha256,
          entryPath,
          protected: Boolean(nextPasswordHash),
          passwordHash: nextPasswordHash,
          encryptedPassword: nextEncryptedPassword,
          ownerKeyHash: previous.ownerKeyHash ?? null,
          files: staged.files,
        };
        const nextTeamSso = teamSso === undefined ? previous.team_sso : teamSso !== false;
        if (nextTeamSso !== undefined) metadata.team_sso = nextTeamSso;
        applyDetails(metadata, details, previous, updatedAt);
        await this.#writeMetadata(staged.tempDirectory, metadata);

        await rename(finalDirectory, retiredDirectory);
        swapped = true;
        try {
          await rename(staged.tempDirectory, finalDirectory);
        } catch (error) {
          await rename(retiredDirectory, finalDirectory);
          swapped = false;
          throw error;
        }
        try {
          await this.#appendAudit({
            timestamp: updatedAt,
            action: 'replace',
            actor,
            slug,
            kind: kind ?? packageKind(previous),
            versionId,
            previousVersionId: previous.versionId,
            fileCount: staged.fileCount,
            bytes: staged.size,
            ...(grant?.audit ?? {}),
          });
        } catch (error) {
          await rename(finalDirectory, staged.tempDirectory);
          await rename(retiredDirectory, finalDirectory);
          swapped = false;
          throw error;
        }
        committed = true;
        await rm(retiredDirectory, { recursive: true, force: true });
        return metadata;
      } finally {
        if (!committed) {
          await rm(staged.tempDirectory, { recursive: true, force: true });
          if (!swapped) await rm(retiredDirectory, { recursive: true, force: true });
        }
      }
    });
  }

  async readMetadata(rawSlug) {
    const slug = normalizeSlug(rawSlug);
    const directory = join(this.reportsRoot, slug);
    try {
      const metadata = JSON.parse(await readFile(
        join(directory, 'metadata.json'),
        'utf8',
      ));
      if (!metadata.versionId) {
        metadata.versionId = `legacy-${metadata.sha256}`;
        metadata.fileCount = 1;
        metadata.entryPath = 'index.html';
        metadata.files = [{
          path: 'index.html',
          size: metadata.size,
          sha256: metadata.sha256,
          contentType: 'text/html; charset=utf-8',
        }];
      }
      metadata.kind = packageKind(metadata);
      return metadata;
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw appError('REPORT_NOT_FOUND', 'Report not found.', 404);
      }
      throw error;
    }
  }

  async read(rawSlug, rawPath = null) {
    const slug = normalizeSlug(rawSlug);
    const metadata = await this.readMetadata(slug);
    const path = normalizePackagePath(rawPath ?? metadata.entryPath);
    const directory = join(this.reportsRoot, slug);
    const isLegacy = String(metadata.versionId).startsWith('legacy-');
    if (isLegacy && path !== 'index.html') {
      throw appError('FILE_NOT_FOUND', 'File not found.', 404);
    }
    const manifestEntry = metadata.files.find((file) => file.path === path);
    if (!manifestEntry) throw appError('FILE_NOT_FOUND', 'File not found.', 404);
    try {
      const content = await readFile(isLegacy
        ? join(directory, 'index.html')
        : join(directory, 'site', ...path.split('/')));
      return { content, metadata, file: manifestEntry };
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw appError('FILE_NOT_FOUND', 'File not found.', 404);
      }
      throw error;
    }
  }

  /**
   * List every report (newest first). When `ownerKey` is given, each entry
   * carries `owned: true|false` for that key.
   */
  async list({ ownerKey = null } = {}) {
    const entries = await readdir(this.reportsRoot, { withFileTypes: true });
    const reports = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const metadata = await this.readMetadata(entry.name);
        const report = publicMetadata(metadata);
        if (ownerKey !== null) report.owned = ownsReport(metadata, ownerKey);
        reports.push(report);
      } catch (error) {
        if (error.code !== 'REPORT_NOT_FOUND') throw error;
      }
    }
    return reports.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  /**
   * Change a report's details (title, reportDate, reportType, clientSlug)
   * without re-uploading. The versionId stays, so viewer cookies keep working.
   * `authorize` runs under the slug lock against the current metadata.
   */
  async updateDetails(rawSlug, details = {}, { actor = 'uploader', authorize = null } = {}) {
    const slug = normalizeSlug(rawSlug);
    return this.#withSlugLock(slug, async () => {
      const metadata = await this.readMetadata(slug);
      if (typeof authorize === 'function') await authorize(metadata);
      const changed = [...DETAIL_KEYS, 'clientSlug'].filter((key) => details[key] !== undefined);
      if (!changed.length) return publicMetadata(metadata);

      const directory = join(this.reportsRoot, slug);
      const metadataPath = join(directory, 'metadata.json');
      const timestamp = new Date().toISOString();
      const updatedMetadata = applyDetails({ ...metadata }, details, metadata, timestamp);
      const tempPath = join(directory, `.metadata-${randomUUID()}.json`);
      await writeFile(
        tempPath,
        `${JSON.stringify(updatedMetadata, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600, flag: 'wx' },
      );
      await rename(tempPath, metadataPath);
      try {
        await this.#appendAudit({
          timestamp,
          action: 'update-details',
          actor,
          slug,
          versionId: metadata.versionId,
          changed,
          ...(details.clientSlug !== undefined
            ? { previousClientSlug: metadata.clientSlug ?? null, clientSlug: updatedMetadata.clientSlug ?? null }
            : {}),
        });
      } catch (error) {
        const rollbackPath = join(directory, `.metadata-rollback-${randomUUID()}.json`);
        await writeFile(
          rollbackPath,
          `${JSON.stringify(metadata, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600, flag: 'wx' },
        );
        await rename(rollbackPath, metadataPath);
        throw error;
      } finally {
        await rm(tempPath, { force: true });
      }
      return publicMetadata(updatedMetadata);
    });
  }

  /**
   * Goals readers added in a goals card, shared by everyone who can open the
   * report. scope comes from sharedGoalsScope(): a normalized client or report
   * slug with a prefix, so it is a safe file name. They live outside the report's
   * own folder: replacing the report keeps them.
   */
  async readSharedGoals(scope) {
    return this.#readSharedList(scope, 'goals');
  }

  /** Apply one change to a scope's shared goals, one writer at a time; returns the new list. */
  async changeSharedGoals(scope, change) {
    return this.#changeSharedList(scope, 'goals', change);
  }

  /** Priorities readers added in a Monthly priorities card: kept like the shared goals, in a file of their own. */
  async readSharedPriorities(scope) {
    return this.#readSharedList(scope, 'priorities');
  }

  /** Apply one change to a scope's shared priorities, one writer at a time; returns the new list. */
  async changeSharedPriorities(scope, change) {
    return this.#changeSharedList(scope, 'priorities', change);
  }

  /** Tasks readers added in a task table: kept like the shared goals, in a file of their own. */
  async readSharedTasks(scope) {
    return this.#readSharedList(scope, 'tasks');
  }

  /** Apply one change to a scope's shared tasks, one writer at a time; returns the new list. */
  async changeSharedTasks(scope, change) {
    return this.#changeSharedList(scope, 'tasks', change);
  }

  /**
   * The note the team wrote on a report's Overview, or null when it has none. scope comes from
   * sharedNoteScope(). Like the goals it lives outside the report's folder: replacing the report keeps it.
   */
  async readSharedNote(scope) {
    try {
      const stored = JSON.parse(await readFile(join(this.sharedRoot, `${scope}-note.json`), 'utf8'));
      return stored.note && typeof stored.note === 'object' ? stored.note : null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  /** Apply one change to a report's note, one writer at a time; returns the new note. null removes it. */
  async changeSharedNote(scope, change) {
    return this.#withSlugLock(`shared:${scope}:note`, async () => {
      const note = change(await this.readSharedNote(scope));
      const finalPath = join(this.sharedRoot, `${scope}-note.json`);
      if (note === null) {
        await rm(finalPath, { force: true });
        return null;
      }
      const tempPath = join(this.sharedRoot, `.${scope}-note-${randomUUID()}.json`);
      try {
        await writeFile(tempPath, JSON.stringify({ note }, null, 2), { mode: 0o600 });
        await rename(tempPath, finalPath);
      } finally {
        await rm(tempPath, { force: true });
      }
      return note;
    });
  }

  /** kind: 'goals' or 'tasks'. The file holds { [kind]: [...] }. */
  async #readSharedList(scope, kind) {
    try {
      const stored = JSON.parse(await readFile(join(this.sharedRoot, `${scope}-${kind}.json`), 'utf8'));
      return Array.isArray(stored[kind]) ? stored[kind] : [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async #changeSharedList(scope, kind, change) {
    return this.#withSlugLock(`shared:${scope}:${kind}`, async () => {
      const list = change(await this.#readSharedList(scope, kind));
      const finalPath = join(this.sharedRoot, `${scope}-${kind}.json`);
      const tempPath = join(this.sharedRoot, `.${scope}-${kind}-${randomUUID()}.json`);
      try {
        await writeFile(tempPath, JSON.stringify({ [kind]: list }, null, 2), { mode: 0o600 });
        await rename(tempPath, finalPath);
      } finally {
        await rm(tempPath, { force: true });
      }
      return list;
    });
  }

  /** A client's settings (viewer password), or null when it has none. */
  async readClient(rawClientSlug) {
    const clientSlug = normalizeClientSlug(rawClientSlug);
    try {
      return JSON.parse(await readFile(join(this.clientsRoot, `${clientSlug}.json`), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  /**
   * Set or remove the client's viewer password. One password opens every
   * report in the client's folder. A new pwVersion signs out every viewer.
   */
  async setClientPassword(rawClientSlug, {
    passwordHash = null,
    encryptedPassword = null,
    actor = 'admin',
  } = {}) {
    const clientSlug = normalizeClientSlug(rawClientSlug);
    return this.#withSlugLock(`client:${clientSlug}`, async () => {
      const previous = await this.readClient(clientSlug);
      const timestamp = new Date().toISOString();
      const record = {
        slug: clientSlug,
        passwordHash: passwordHash || null,
        encryptedPassword: passwordHash ? encryptedPassword ?? null : null,
        pwVersion: randomUUID(),
        updatedAt: timestamp,
      };
      const finalPath = join(this.clientsRoot, `${clientSlug}.json`);
      const tempPath = join(this.clientsRoot, `.${clientSlug}-${randomUUID()}.json`);
      await writeFile(tempPath, `${JSON.stringify(record, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx',
      });
      await rename(tempPath, finalPath);
      await this.#appendAudit({
        timestamp,
        action: 'set-client-password',
        actor,
        clientSlug,
        protected: Boolean(record.passwordHash),
        previouslyProtected: Boolean(previous?.passwordHash),
      });
      return record;
    });
  }

  /**
   * The client's archive: its reports that have a reportType, newest report
   * date first. A superseded copy (redirectTo) is left out: its link leads on.
   */
  async listClientReports(rawClientSlug) {
    const clientSlug = normalizeClientSlug(rawClientSlug);
    const reports = (await this.list()).filter((report) => (
      report.clientSlug === clientSlug && report.reportType && !report.redirectTo
        && packageKind(report) === 'report'
    ));
    return reports.sort(compareClientReports);
  }

  async assignClient(rawSlug, rawClientSlug) {
    const slug = normalizeSlug(rawSlug);
    const clientSlug = rawClientSlug ? normalizeClientSlug(rawClientSlug) : null;
    return this.#withSlugLock(slug, async () => {
      const metadata = await this.readMetadata(slug);
      const previousClientSlug = metadata.clientSlug ?? null;
      if (previousClientSlug === clientSlug) return publicMetadata(metadata);

      const directory = join(this.reportsRoot, slug);
      const metadataPath = join(directory, 'metadata.json');
      const previousMetadata = { ...metadata };
      const timestamp = new Date().toISOString();
      const updatedMetadata = {
        ...metadata,
        clientSlug,
        clientAssignedAt: timestamp,
      };
      const tempPath = join(directory, `.metadata-${randomUUID()}.json`);
      await writeFile(
        tempPath,
        `${JSON.stringify(updatedMetadata, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600, flag: 'wx' },
      );
      await rename(tempPath, metadataPath);
      try {
        await this.#appendAudit({
          timestamp,
          action: 'assign-client',
          actor: 'admin',
          slug,
          versionId: metadata.versionId,
          previousClientSlug,
          clientSlug,
        });
      } catch (error) {
        const rollbackPath = join(directory, `.metadata-rollback-${randomUUID()}.json`);
        await writeFile(
          rollbackPath,
          `${JSON.stringify(previousMetadata, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600, flag: 'wx' },
        );
        await rename(rollbackPath, metadataPath);
        throw error;
      } finally {
        await rm(tempPath, { force: true });
      }
      return publicMetadata(updatedMetadata);
    });
  }

  /**
   * Set, change, or remove a report's viewer password without re-uploading.
   * `passwordHash` null removes protection; a string sets a new one, and
   * `encryptedPassword` travels with it. Issues a new versionId so viewer
   * cookies from before the change stop working. `authorize` runs under the
   * slug lock against the current metadata and may throw to refuse.
   */
  async setPassword(rawSlug, {
    passwordHash = null,
    encryptedPassword = null,
    actor = 'uploader',
    authorize = null,
  } = {}) {
    const slug = normalizeSlug(rawSlug);
    return this.#withSlugLock(slug, async () => {
      const metadata = await this.readMetadata(slug);
      if (typeof authorize === 'function') await authorize(metadata);
      if (String(metadata.versionId).startsWith('legacy-')) {
        throw appError(
          'LEGACY_REPORT',
          'This report predates versioning. Delete it and publish again.',
          409,
        );
      }
      const directory = join(this.reportsRoot, slug);
      const metadataPath = join(directory, 'metadata.json');
      const previousMetadata = { ...metadata };
      const timestamp = new Date().toISOString();
      const versionId = randomUUID();
      const updatedMetadata = {
        ...metadata,
        versionId,
        previousVersionId: metadata.versionId,
        updatedAt: timestamp,
        protected: Boolean(passwordHash),
        passwordHash,
        encryptedPassword: passwordHash ? encryptedPassword : null,
      };
      const tempPath = join(directory, `.metadata-${randomUUID()}.json`);
      await writeFile(
        tempPath,
        `${JSON.stringify(updatedMetadata, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600, flag: 'wx' },
      );
      await rename(tempPath, metadataPath);
      try {
        await this.#appendAudit({
          timestamp,
          action: 'set-password',
          actor,
          slug,
          versionId,
          previousVersionId: metadata.versionId,
          protected: Boolean(passwordHash),
          previouslyProtected: Boolean(metadata.protected),
        });
      } catch (error) {
        const rollbackPath = join(directory, `.metadata-rollback-${randomUUID()}.json`);
        await writeFile(
          rollbackPath,
          `${JSON.stringify(previousMetadata, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600, flag: 'wx' },
        );
        await rename(rollbackPath, metadataPath);
        throw error;
      } finally {
        await rm(tempPath, { force: true });
      }
      return publicMetadata(updatedMetadata);
    });
  }

  /**
   * Turn team Google sign-in on or off for one report. Viewer-password
   * cookies keep working (no new versionId); team sessions are checked
   * against the flag on every request, so the change applies at once.
   */
  async setTeamSso(rawSlug, { teamSso, actor = 'uploader', authorize = null } = {}) {
    const slug = normalizeSlug(rawSlug);
    return this.#withSlugLock(slug, async () => {
      const metadata = await this.readMetadata(slug);
      if (typeof authorize === 'function') await authorize(metadata);
      if (String(metadata.versionId).startsWith('legacy-')) {
        throw appError(
          'LEGACY_REPORT',
          'This report predates versioning. Delete it and publish again.',
          409,
        );
      }
      const directory = join(this.reportsRoot, slug);
      const metadataPath = join(directory, 'metadata.json');
      const previousMetadata = { ...metadata };
      const timestamp = new Date().toISOString();
      const updatedMetadata = { ...metadata, team_sso: teamSso !== false };
      const tempPath = join(directory, `.metadata-${randomUUID()}.json`);
      await writeFile(
        tempPath,
        `${JSON.stringify(updatedMetadata, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600, flag: 'wx' },
      );
      await rename(tempPath, metadataPath);
      try {
        await this.#appendAudit({
          timestamp,
          action: 'set-team-sso',
          actor,
          slug,
          versionId: metadata.versionId,
          team_sso: updatedMetadata.team_sso,
          protected: Boolean(metadata.protected),
        });
      } catch (error) {
        const rollbackPath = join(directory, `.metadata-rollback-${randomUUID()}.json`);
        await writeFile(
          rollbackPath,
          `${JSON.stringify(previousMetadata, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600, flag: 'wx' },
        );
        await rename(rollbackPath, metadataPath);
        throw error;
      } finally {
        await rm(tempPath, { force: true });
      }
      return publicMetadata(updatedMetadata);
    });
  }

  /**
   * Delete a package and free its slug. `authorize` runs under the slug lock
   * against the current metadata and may throw to refuse.
   */
  async delete(rawSlug, { actor = 'admin', authorize = null } = {}) {
    const slug = normalizeSlug(rawSlug);
    // The redirect lock, then the slug's (the order the details route takes
    // them): the copies that led to this report are cleared before the slug is
    // free again, so a package uploaded later under it inherits none of their
    // visitors, and no redirect saved for that package is cleared by this delete.
    return this.withRedirectLock(() => this.#withSlugLock(slug, async () => {
      const metadata = await this.readMetadata(slug);
      if (typeof authorize === 'function') await authorize(metadata);
      const finalDirectory = join(this.reportsRoot, slug);
      const deletedDirectory = join(this.tempRoot, `deleted-${slug}-${randomUUID()}`);
      await rename(finalDirectory, deletedDirectory);
      try {
        await this.#appendAudit({
          timestamp: new Date().toISOString(),
          action: 'delete',
          actor,
          slug,
          versionId: metadata.versionId,
          fileCount: metadata.fileCount,
          bytes: metadata.size,
        });
      } catch (error) {
        await rename(deletedDirectory, finalDirectory);
        throw error;
      }
      await rm(deletedDirectory, { recursive: true, force: true });
      for (const report of await this.list()) {
        if (report.redirectTo !== slug) continue;
        try {
          await this.updateDetails(report.slug, { redirectTo: null }, { actor });
        } catch (error) {
          if (error.code !== 'REPORT_NOT_FOUND') throw error;
        }
      }
      return publicMetadata(metadata);
    }));
  }

  /**
   * Redirect changes run one at a time: saving one (check and write), and
   * clearing those that led to a deleted report. Overlapping saves then cannot
   * point two reports at each other.
   */
  async withRedirectLock(operation) {
    return this.#withSlugLock('redirects:', operation);
  }

  async timeline({ limit = 50, offset = 0 } = {}) {
    let text;
    try {
      text = await readFile(this.auditPath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return { events: [], hasMore: false };
      throw error;
    }
    const events = text
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .reverse();
    return {
      events: events.slice(offset, offset + limit),
      hasMore: offset + limit < events.length,
    };
  }
}
