import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface StorageAdapter {
  saveDataUrl(dataUrl: string, folder?: string): Promise<string>;
  saveBuffer(buffer: Buffer, ext: string, folder?: string): Promise<string>;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/gif': 'gif'
};

export function parseDataUrl(dataUrl: string): { buffer: Buffer; ext: string } {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid base64 data URL');
  }
  const mime = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mime] ?? 'png';
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 12 * 1024 * 1024) {
    throw new Error('Image exceeds 12MB size limit');
  }
  return { buffer, ext };
}

export class LocalDiskStorage implements StorageAdapter {
  readonly rootDir: string;
  readonly publicPrefix: string;

  constructor(rootDir: string, publicPrefix = '/uploads') {
    this.rootDir = rootDir;
    this.publicPrefix = publicPrefix;
    fs.mkdirSync(rootDir, { recursive: true });
  }

  async saveDataUrl(dataUrl: string, folder = 'media'): Promise<string> {
    const { buffer, ext } = parseDataUrl(dataUrl);
    return this.saveBuffer(buffer, ext, folder);
  }

  async saveBuffer(buffer: Buffer, ext: string, folder = 'media'): Promise<string> {
    const cleanFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '');
    const dir = path.join(this.rootDir, cleanFolder);
    fs.mkdirSync(dir, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const fullPath = path.join(dir, filename);
    await fs.promises.writeFile(fullPath, buffer);
    return `${this.publicPrefix}/${cleanFolder}/${filename}`;
  }
}
