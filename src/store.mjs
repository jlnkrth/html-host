import { createHash, randomUUID } from 'node:crypto';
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
  applicationError,
  normalizePackagePath,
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

function publicMetadata(metadata) {
  const { passwordHash: _passwordHash, ...safe } = metadata;
  return safe;
}

export class PageStore {
  constructor(root) {
    this.root = root;
    this.pagesRoot = join(root, 'pages');
    this.tempRoot = join(root, '.tmp');
    this.auditPath = join(root, 'audit.jsonl');
    this.slugLocks = new Map();
    this.auditTail = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.pagesRoot, { recursive: true, mode: 0o700 });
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

  async publish({ slug: rawSlug, files, passwordHash = null }) {
    const slug = normalizeSlug(rawSlug);
    return this.#withSlugLock(slug, async () => {
      const normalizedFiles = files.map((file) => ({
        path: normalizePackagePath(file.path),
        content: Buffer.isBuffer(file.content)
          ? file.content
          : Buffer.from(file.content),
      }));
      if (!normalizedFiles.length) {
        throw applicationError('FILE_REQUIRED', 'Choose at least one file.');
      }
      const paths = new Set();
      for (const file of normalizedFiles) {
        const key = file.path.toLowerCase();
        if (paths.has(key)) {
          throw applicationError('DUPLICATE_FILE_PATH', `Duplicate file path: ${file.path}.`);
        }
        paths.add(key);
      }
      const htmlFiles = normalizedFiles
        .filter((file) => /\.html?$/i.test(file.path))
        .map((file) => file.path)
        .sort();
      if (!htmlFiles.length) {
        throw applicationError('HTML_REQUIRED', 'The upload needs at least one HTML file.');
      }

      const finalDirectory = join(this.pagesRoot, slug);
      try {
        await access(finalDirectory);
        throw applicationError('SLUG_EXISTS', 'That slug is already in use.', 409);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }

      const versionId = randomUUID();
      const tempDirectory = join(this.tempRoot, `${slug}-${versionId}`);
      const siteDirectory = join(tempDirectory, 'site');
      await mkdir(siteDirectory, { recursive: true, mode: 0o700 });
      let published = false;
      try {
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
        const entryPath = paths.has('index.html')
          ? normalizedFiles.find((file) => file.path.toLowerCase() === 'index.html').path
          : htmlFiles[0];
        const createdAt = new Date().toISOString();
        const metadata = {
          slug,
          versionId,
          createdAt,
          size: totalBytes,
          fileCount: manifest.length,
          sha256: packageHash.digest('hex'),
          entryPath,
          protected: Boolean(passwordHash),
          passwordHash,
          files: manifest,
        };
        await writeFile(
          join(tempDirectory, 'metadata.json'),
          `${JSON.stringify(metadata, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600, flag: 'wx' },
        );
        try {
          await rename(tempDirectory, finalDirectory);
          published = true;
        } catch (error) {
          if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') {
            throw applicationError('SLUG_EXISTS', 'That slug is already in use.', 409);
          }
          throw error;
        }
        try {
          await this.#appendAudit({
            timestamp: createdAt,
            action: 'publish',
            actor: 'uploader',
            slug,
            versionId,
            fileCount: manifest.length,
            bytes: totalBytes,
          });
        } catch (error) {
          await rm(finalDirectory, { recursive: true, force: true });
          published = false;
          throw error;
        }
        return metadata;
      } finally {
        if (!published) {
          await rm(tempDirectory, { recursive: true, force: true });
        }
      }
    });
  }

  async readMetadata(rawSlug) {
    const slug = normalizeSlug(rawSlug);
    const directory = join(this.pagesRoot, slug);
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
      return metadata;
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw applicationError('PAGE_NOT_FOUND', 'Page not found.', 404);
      }
      throw error;
    }
  }

  async read(rawSlug, rawPath = null) {
    const slug = normalizeSlug(rawSlug);
    const metadata = await this.readMetadata(slug);
    const path = normalizePackagePath(rawPath ?? metadata.entryPath);
    const directory = join(this.pagesRoot, slug);
    const isLegacy = String(metadata.versionId).startsWith('legacy-');
    if (isLegacy && path !== 'index.html') {
      throw applicationError('FILE_NOT_FOUND', 'File not found.', 404);
    }
    const manifestEntry = metadata.files.find((file) => file.path === path);
    if (!manifestEntry) throw applicationError('FILE_NOT_FOUND', 'File not found.', 404);
    try {
      const content = await readFile(isLegacy
        ? join(directory, 'index.html')
        : join(directory, 'site', ...path.split('/')));
      return { content, metadata, file: manifestEntry };
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw applicationError('FILE_NOT_FOUND', 'File not found.', 404);
      }
      throw error;
    }
  }

  async list() {
    const entries = await readdir(this.pagesRoot, { withFileTypes: true });
    const reports = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        reports.push(publicMetadata(await this.readMetadata(entry.name)));
      } catch (error) {
        if (error.code !== 'PAGE_NOT_FOUND') throw error;
      }
    }
    return reports.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async delete(rawSlug) {
    const slug = normalizeSlug(rawSlug);
    return this.#withSlugLock(slug, async () => {
      const metadata = await this.readMetadata(slug);
      const finalDirectory = join(this.pagesRoot, slug);
      const deletedDirectory = join(this.tempRoot, `deleted-${slug}-${randomUUID()}`);
      await rename(finalDirectory, deletedDirectory);
      try {
        await this.#appendAudit({
          timestamp: new Date().toISOString(),
          action: 'delete',
          actor: 'admin',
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
      return publicMetadata(metadata);
    });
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
