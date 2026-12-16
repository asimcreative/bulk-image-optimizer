import sharp from 'sharp';
import { DEFAULT_QUALITY } from './options.js';

/** File extension written for each output format. */
export const EXTENSION_FOR = { jpeg: '.jpg', png: '.png', webp: '.webp', avif: '.avif' };

/**
 * Maps the format reported by sharp's metadata() to the format we encode
 * when --format original is used. GIF has no good lossy encoder, so a
 * first-frame GIF is written as PNG.
 */
export function sourceToOutputFormat(sourceFormat, compression) {
  switch (sourceFormat) {
    case 'jpeg':
    case 'png':
    case 'webp':
      return sourceFormat;
    case 'heif':
      return compression === 'av1' ? 'avif' : null;
    case 'gif':
      return 'png';
    default:
      return null;
  }
}

/** Parses a background colour; "transparent" is accepted as a keyword. */
export function parseBackground(value) {
  if (!value || value === 'transparent') return { r: 255, g: 255, b: 255, alpha: 0 };
  return value;
}

/** Throws if sharp cannot understand the colour string. */
export async function assertValidColor(value) {
  try {
    await sharp({ create: { width: 1, height: 1, channels: 4, background: parseBackground(value) } })
      .png()
      .toBuffer();
  } catch {
    throw new Error(`Invalid --background colour: "${value}"`);
  }
}

/**
 * Size after fitting (w, h) inside (maxW, maxH) without enlarging.
 * Either bound may be undefined.
 */
export function fitInside(w, h, maxW, maxH) {
  const scale = Math.min(1, maxW ? maxW / w : 1, maxH ? maxH / h : 1);
  if (scale === 1) return { width: w, height: h };
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

function applyEncoder(img, format, quality) {
  const q = quality ?? DEFAULT_QUALITY[format];
  switch (format) {
    case 'jpeg':
      return img.jpeg({ quality: q, mozjpeg: true });
    case 'webp':
      return img.webp({ quality: q, effort: 4 });
    case 'avif':
      return img.avif({ quality: q, effort: 4 });
    case 'png':
      // Lossless by default. With an explicit --quality, quantise to a
      // palette, which is usually a large saving for flat graphics.
      return q == null
        ? img.png({ compressionLevel: 9, adaptiveFiltering: true })
        : img.png({ compressionLevel: 9, adaptiveFiltering: true, palette: true, quality: q });
    default:
      throw new Error(`Unsupported output format: ${format}`);
  }
}

/**
 * Reads image metadata needed to plan the transform.
 * Width and height are reported after EXIF orientation is applied.
 */
export async function inspect(buffer) {
  const meta = await sharp(buffer).metadata();
  const oriented = meta.autoOrient ?? { width: meta.width, height: meta.height };
  return {
    format: meta.format,
    compression: meta.compression,
    width: oriented.width,
    height: oriented.height,
    pages: meta.pages ?? 1,
    hasAlpha: Boolean(meta.hasAlpha),
  };
}

/**
 * Runs one image through the pipeline and returns the encoded bytes.
 *
 * Order: auto-orient -> resize (fit inside, never enlarge) -> optional square
 * canvas -> flatten for JPEG -> encode. Metadata is stripped unless
 * `strip` is false; orientation is always baked into the pixels first.
 *
 * @param {Buffer} buffer source image bytes
 * @param {object} opts
 * @param {'jpeg'|'png'|'webp'|'avif'} opts.format output format (already resolved)
 * @param {number} [opts.quality]
 * @param {number} [opts.maxWidth]
 * @param {number} [opts.maxHeight]
 * @param {number} [opts.square] side of the square canvas in pixels
 * @param {string} [opts.background] colour for the square padding / JPEG flattening
 * @param {boolean} [opts.strip=true]
 * @param {object} [opts.meta] result of inspect(), to avoid decoding twice
 * @returns {Promise<{ data: Buffer, width: number, height: number, format: string }>}
 */
export async function transform(buffer, opts) {
  const meta = opts.meta ?? (await inspect(buffer));
  const background = parseBackground(opts.background);
  let img = sharp(buffer).autoOrient();

  let width = meta.width;
  let height = meta.height;

  if (opts.square) {
    const fitted = fitInside(width, height, opts.square, opts.square);
    if (fitted.width !== width || fitted.height !== height) {
      img = img.resize(fitted.width, fitted.height, { fit: 'fill' });
    }
    const padX = opts.square - fitted.width;
    const padY = opts.square - fitted.height;
    if (padX > 0 || padY > 0) {
      img = img.extend({
        top: Math.floor(padY / 2),
        bottom: Math.ceil(padY / 2),
        left: Math.floor(padX / 2),
        right: Math.ceil(padX / 2),
        background,
      });
    }
    width = opts.square;
    height = opts.square;
  } else if (opts.maxWidth || opts.maxHeight) {
    const fitted = fitInside(width, height, opts.maxWidth, opts.maxHeight);
    if (fitted.width !== width || fitted.height !== height) {
      img = img.resize(fitted.width, fitted.height, { fit: 'fill' });
      width = fitted.width;
      height = fitted.height;
    }
  }

  if (opts.format === 'jpeg') {
    // JPEG has no alpha channel: composite onto the background colour
    // (white when the background is "transparent").
    const flat = typeof background === 'string' ? background : '#ffffff';
    img = img.flatten({ background: flat });
  }

  if (opts.strip === false) img = img.keepMetadata();

  img = applyEncoder(img, opts.format, opts.quality);
  const { data, info } = await img.toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, format: opts.format };
}
