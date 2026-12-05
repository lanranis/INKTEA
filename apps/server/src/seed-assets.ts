import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SubjectBbox } from '@mydaily/shared';

export interface SeedPhotoAsset {
  key: 'camera' | 'cup' | 'leaf' | 'book' | 'headphones' | 'matcha' | 'croissant' | 'walkman';
  origPath: string;
  cutoutPath: string;
  stickerPath: string;
  width: number;
  height: number;
  subjectBbox: SubjectBbox;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_ASSET_DIR = path.resolve(__dirname, '../assets/seed');

export const SEED_PHOTO_ASSETS: SeedPhotoAsset[] = [
  {
    key: 'camera',
    origPath: path.join(SEED_ASSET_DIR, 'camera-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'camera-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'camera-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.1854, y: 0.5097, w: 0.3458, h: 0.3125 }
  },
  {
    key: 'cup',
    origPath: path.join(SEED_ASSET_DIR, 'cup-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'cup-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'cup-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.5198, y: 0.5431, w: 0.3198, h: 0.3125 }
  },
  {
    key: 'leaf',
    origPath: path.join(SEED_ASSET_DIR, 'leaf-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'leaf-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'leaf-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.4844, y: 0.2069, w: 0.3344, h: 0.5667 }
  },
  {
    key: 'book',
    origPath: path.join(SEED_ASSET_DIR, 'book-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'book-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'book-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.0938, y: 0.3653, w: 0.8396, h: 0.5111 }
  },
  {
    key: 'headphones',
    origPath: path.join(SEED_ASSET_DIR, 'headphones-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'headphones-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'headphones-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.2948, y: 0.2083, w: 0.4125, h: 0.5708 }
  },
  {
    key: 'matcha',
    origPath: path.join(SEED_ASSET_DIR, 'matcha-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'matcha-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'matcha-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.3771, y: 0.1181, w: 0.3104, h: 0.7472 }
  },
  {
    key: 'croissant',
    origPath: path.join(SEED_ASSET_DIR, 'croissant-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'croissant-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'croissant-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.275, y: 0.2986, w: 0.4573, h: 0.4306 }
  },
  {
    key: 'walkman',
    origPath: path.join(SEED_ASSET_DIR, 'walkman-orig.jpg'),
    cutoutPath: path.join(SEED_ASSET_DIR, 'walkman-cutout.png'),
    stickerPath: path.join(SEED_ASSET_DIR, 'walkman-sticker.png'),
    width: 960,
    height: 720,
    subjectBbox: { x: 0.2875, y: 0.2417, w: 0.4354, h: 0.5319 }
  }
];

export function readSeedBuffers(asset: SeedPhotoAsset): {
  original: Buffer;
  originalExt: string;
  cutout: Buffer;
  cutoutExt: string;
  sticker: Buffer;
  stickerExt: string;
} {
  if (
    fs.existsSync(asset.origPath) &&
    fs.existsSync(asset.cutoutPath) &&
    fs.existsSync(asset.stickerPath)
  ) {
    return {
      original: fs.readFileSync(asset.origPath),
      originalExt: 'jpg',
      cutout: fs.readFileSync(asset.cutoutPath),
      cutoutExt: 'png',
      sticker: fs.readFileSync(asset.stickerPath),
      stickerExt: 'png'
    };
  }
  // Tiny valid fallback PNG if static seed files are absent in isolated unit tests
  const fallback = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  return {
    original: fallback,
    originalExt: 'png',
    cutout: fallback,
    cutoutExt: 'png',
    sticker: fallback,
    stickerExt: 'png'
  };
}
