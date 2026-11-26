import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fail } from '../../common/http';
import { config } from '../../config';

export const PUBLIC_DIR = () => path.resolve(config.storageDir, 'public');

const ALLOWED: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export interface UploadedFile {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname?: string;
}

/**
 * Local-disk storage for development (STORAGE_DRIVER=local). Production swaps in an S3-compatible
 * store hosted in India (NFR-11); callers only use save / remove / publicUrl.
 */
@Injectable()
export class StorageService {
  constructor() {
    if (!existsSync(PUBLIC_DIR())) mkdirSync(PUBLIC_DIR(), { recursive: true });
  }

  async saveImage(file: UploadedFile | undefined, folder: string, maxMb = 8): Promise<string> {
    if (!file) throw fail('VALIDATION_FAILED', { path: 'file', issue: 'Choose a photo to upload' });
    const ext = ALLOWED[file.mimetype];
    if (!ext) throw fail('VALIDATION_FAILED', { path: 'file', issue: 'Upload a JPG, PNG or WebP image' });
    if (file.size > maxMb * 1024 * 1024) throw fail('VALIDATION_FAILED', { path: 'file', issue: `Photo must be under ${maxMb} MB` });
    const safeFolder = folder.replace(/[^\w/-]/g, '');
    const dir = path.join(PUBLIC_DIR(), safeFolder);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const name = `${randomUUID()}.${ext}`;
    await writeFile(path.join(dir, name), file.buffer);
    return `public/${safeFolder}/${name}`;
  }

  publicUrl(key: string): string {
    return `${config.publicBaseUrl}/files/${key}`;
  }

  async remove(key: string) {
    const root = path.resolve(config.storageDir);
    const full = path.resolve(root, key);
    if (full.startsWith(root)) await unlink(full).catch(() => undefined);
  }
}
