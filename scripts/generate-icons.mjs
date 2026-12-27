import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const publicDir = path.resolve('public');
await mkdir(publicDir, { recursive: true });

function buildSvg({ rounded = true, scale = 1, discRadius = 154 }) {
  const bg = rounded
    ? '<rect width="512" height="512" rx="116" fill="url(#bg)"/>'
    : '<rect width="512" height="512" fill="url(#bg)"/>';
  const inner = `
    <circle cx="256" cy="256" r="${discRadius}" fill="url(#disc)"/>
    <circle cx="256" cy="256" r="${discRadius}" fill="url(#shine)"/>
    <circle cx="256" cy="256" r="${(discRadius * 0.83).toFixed(1)}" fill="none" stroke="#1c1b18" stroke-opacity="0.14" stroke-width="5"/>
    <circle cx="256" cy="256" r="${(discRadius * 0.66).toFixed(1)}" fill="none" stroke="#1c1b18" stroke-opacity="0.12" stroke-width="5"/>
    <g fill="#1c1b18" transform="translate(256 256) scale(${scale}) translate(-256 -256)">
      <rect x="184" y="232" width="20" height="48" rx="10"/>
      <rect x="214" y="210" width="20" height="92" rx="10"/>
      <rect x="244" y="176" width="24" height="160" rx="12"/>
      <rect x="278" y="210" width="20" height="92" rx="10"/>
      <rect x="308" y="232" width="20" height="48" rx="10"/>
    </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2d2b25"/>
      <stop offset="1" stop-color="#141311"/>
    </linearGradient>
    <linearGradient id="disc" x1="0.15" y1="0.08" x2="0.85" y2="0.96">
      <stop offset="0" stop-color="#FF8A5E"/>
      <stop offset="0.5" stop-color="#F25C33"/>
      <stop offset="1" stop-color="#D9431D"/>
    </linearGradient>
    <radialGradient id="shine" cx="0.32" cy="0.24" r="0.8">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.28"/>
      <stop offset="0.55" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  ${bg}
  ${inner}
</svg>`;
}

const iconSvg = buildSvg({ rounded: true, scale: 1, discRadius: 154 });
const maskableSvg = buildSvg({ rounded: false, scale: 0.78, discRadius: 122 });
const appleSvg = buildSvg({ rounded: false, scale: 1, discRadius: 154 });

await writeFile(path.join(publicDir, 'icon.svg'), iconSvg, 'utf8');

async function renderPng(svg, size, filename) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(path.join(publicDir, filename));
}

await renderPng(iconSvg, 192, 'pwa-192x192.png');
await renderPng(iconSvg, 512, 'pwa-512x512.png');
await renderPng(maskableSvg, 512, 'pwa-maskable-512x512.png');
await renderPng(appleSvg, 180, 'apple-touch-icon.png');

/** Pack PNG images into a multi-size Windows icon. */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((item) => item.data)]);
}

async function renderIco(svg, sizes, filename) {
  const images = await Promise.all(
    sizes.map(async (size) => ({
      size,
      data: await sharp(Buffer.from(svg)).resize(size, size).png().toBuffer(),
    })),
  );
  await writeFile(path.join(publicDir, filename), buildIco(images));
}

await renderIco(iconSvg, [16, 32, 48], 'favicon.ico');

// Desktop app icons for Electron and electron-builder (see electron-builder.yml).
const buildDir = path.resolve('build');
await mkdir(buildDir, { recursive: true });
await sharp(Buffer.from(iconSvg)).resize(1024, 1024).png().toFile(path.join(buildDir, 'icon.png'));
const desktopIcoSizes = [16, 24, 32, 48, 64, 128, 256];
const desktopIcoImages = await Promise.all(
  desktopIcoSizes.map(async (size) => ({
    size,
    data: await sharp(Buffer.from(iconSvg)).resize(size, size).png().toBuffer(),
  })),
);
await writeFile(path.join(buildDir, 'icon.ico'), buildIco(desktopIcoImages));

console.log(
  'Icons written to public/ and build/: icon.svg, pwa-192, pwa-512, maskable, apple-touch, favicon.ico, desktop icon.png and icon.ico',
);
