// Small previews for cards and galleries. The original file stays untouched for the lightbox.
import sharp from 'sharp';

export function thumbKeyFor(original) {
  return 'thumbs/' + original.replace(/^images\//, '').replace(/\.[a-z0-9]+$/i, '.webp');
}

export async function makeThumb(bytes) {
  return sharp(bytes, { animated: false, limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 70 })
    .toBuffer();
}
