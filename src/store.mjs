import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { applicationError, normalizeSlug } from './validation.mjs';

export class PageStore {
  constructor(root) {
    this.pagesRoot = join(root, 'pages');
    this.temporaryRoot = join(root, '.tmp');
  }

  async initialize() {
    await mkdir(this.pagesRoot, { recursive: true, mode: 0o700 });
    await mkdir(this.temporaryRoot, { recursive: true, mode: 0o700 });
  }

  async publish({ slug: rawSlug, html, passwordHash = null }) {
    const slug = normalizeSlug(rawSlug);
    const finalDirectory = join(this.pagesRoot, slug);
    try {
      await access(finalDirectory);
      throw applicationError('SLUG_EXISTS', 'That slug is already in use.', 409);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    const temporaryDirectory = join(this.temporaryRoot, `${slug}-${randomUUID()}`);
    await mkdir(temporaryDirectory, { mode: 0o700 });
    try {
      const metadata = {
        slug,
        createdAt: new Date().toISOString(),
        size: html.length,
        sha256: createHash('sha256').update(html).digest('hex'),
        protected: Boolean(passwordHash),
        passwordHash,
      };
      await Promise.all([
        writeFile(join(temporaryDirectory, 'index.html'), html, { mode: 0o600, flag: 'wx' }),
        writeFile(
          join(temporaryDirectory, 'metadata.json'),
          `${JSON.stringify(metadata, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600, flag: 'wx' },
        ),
      ]);
      try {
        await rename(temporaryDirectory, finalDirectory);
      } catch (error) {
        if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') {
          throw applicationError('SLUG_EXISTS', 'That slug is already in use.', 409);
        }
        throw error;
      }
      return metadata;
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }

  async read(rawSlug) {
    const slug = normalizeSlug(rawSlug);
    const directory = join(this.pagesRoot, slug);
    try {
      const [html, metadataText] = await Promise.all([
        readFile(join(directory, 'index.html')),
        readFile(join(directory, 'metadata.json'), 'utf8'),
      ]);
      return { html, metadata: JSON.parse(metadataText) };
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw applicationError('PAGE_NOT_FOUND', 'Page not found.', 404);
      }
      throw error;
    }
  }
}
