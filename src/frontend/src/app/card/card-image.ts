import type { CardLayout, ImageWidth } from './card-field';

/**
 * Pictures the user adds from their device. A picture is stored in Anki's media folder under a name
 * derived from its bytes ("pd-img-<hash>.<ext>"), so the same picture added twice - or to two
 * cards - is one file, and an unchanged one is never uploaded again. Rendering only needs that name.
 */

export const IMAGE_FILE_PREFIX = 'pd-img-';

/** Photos are scaled down to this long edge - a card never shows them bigger, and Anki syncs every byte. */
const MAX_EDGE = 1600;
/** A picture already within MAX_EDGE is still re-encoded when its file is bigger than this. */
const MAX_BYTES = 1.5 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

const MIME_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(EXTENSIONS).map(([mime, ext]) => [ext, mime]),
);

// Animated GIFs would lose their animation on a canvas, and SVGs their sharpness: kept as they are.
const KEEP_AS_IS = new Set(['image/gif', 'image/svg+xml']);

export const DEFAULT_IMAGE_WIDTH: ImageWidth = { mode: 'original' };

/** A picture ready for Anki: its bytes and the media file name they get. */
export interface PreparedImage {
  readonly fileName: string;
  readonly blob: Blob;
}

/**
 * Reads a picked/pasted/dropped file into a picture for the card, scaling a large photo down (as
 * WebP, or JPEG where the browser can't encode WebP). Throws a message fit to show the user.
 */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('That file isn’t a picture.');
  }
  const blob = KEEP_AS_IS.has(file.type) ? file : await downscale(file);
  const ext = EXTENSIONS[blob.type];
  if (!ext) {
    throw new Error(`Pictures of type ${blob.type} aren’t supported — use PNG, JPEG, WebP or GIF.`);
  }
  const hash = contentHash(new Uint8Array(await blob.arrayBuffer()));
  return { fileName: `${IMAGE_FILE_PREFIX}${hash}.${ext}`, blob };
}

async function downscale(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This picture couldn’t be read — the browser doesn’t support its format.');
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= MAX_BYTES && EXTENSIONS[file.type]) {
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const webp = await toBlob(canvas, 'image/webp');
    // A browser that can't encode WebP hands back a PNG instead - JPEG is far smaller for photos.
    return webp?.type === 'image/webp' ? webp : ((await toBlob(canvas, 'image/jpeg')) ?? file);
  } finally {
    bitmap.close();
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.88));
}

/** A picture's MIME type from its media file name - for one read back out of Anki. */
export function imageMimeType(fileName: string): string {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

/** Every picture a card side shows - what has to be in Anki's media folder before it's saved. */
export function imageFileNames(layout: CardLayout): string[] {
  const names: string[] = [];
  for (const group of layout) {
    for (const { field } of group.fields) {
      if (field.kind === 'image') names.push(field.fileName);
    }
  }
  return names;
}

/** The inline style giving a picture its width on the card. */
export function imageStyle(width: ImageWidth): string {
  switch (width.mode) {
    case 'full':
      return 'width:100%';
    case 'percent':
      return `width:${clampPercent(width.percent)}%`;
    case 'original':
      return '';
  }
}

export function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(5, Math.round(value))) : 50;
}

// Two independent 32-bit FNV-1a hashes - 64 bits, enough to keep distinct pictures' names apart.
// Not crypto.subtle: that's missing outside a secure context (the app opened by LAN address), and a
// file name has to come out the same wherever the picture is added.
function contentHash(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x050c5d1f;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 0x01000193);
    b = Math.imul(b ^ byte, 0x01000193) ^ (b >>> 15);
  }
  // Lower case: Anki lower-cases media names (see tts.ts).
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
