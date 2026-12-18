// Renders every app icon file from design/app-icon/icon.svg.
//
// Run from the repository root:  node design/app-icon/generate.mjs
// Needs macOS (iconutil) for icon.icns; everything else uses sharp.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CARBON = '#0E1014';

const master = readFileSync(join(ROOT, 'design/app-icon/icon.svg'), 'utf8');
const glyph = master.match(/<path [^>]*\/>/)[0];
const art = `<rect width="1024" height="1024" fill="${CARBON}"/>${glyph}`;

function svg(body, w = 1024, h = 1024) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
}

// Shapes. Each is a 1024-unit drawing; render() scales it to the target size.
const shapes = {
  // Opaque square: iOS, maskable PWA icons and Android launchers mask it themselves.
  square: svg(art),
  // Rounded square on transparent: favicons, PWA "any" icons, Linux, Windows.
  rounded: svg(
    `<clipPath id="c"><rect width="1024" height="1024" rx="224"/></clipPath><g clip-path="url(#c)">${art}</g>`,
  ),
  // Circle: Android's legacy round launcher.
  round: svg(
    `<clipPath id="c"><circle cx="512" cy="512" r="512"/></clipPath><g clip-path="url(#c)">${art}</g>`,
  ),
  // macOS grid: an 824-unit rounded square with a soft shadow, inside a 1024 canvas.
  mac: svg(
    `<defs><filter id="s" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="0.3"/></filter>` +
      `<clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath></defs>` +
      `<rect x="100" y="100" width="824" height="824" rx="185" fill="${CARBON}" filter="url(#s)"/>` +
      `<g transform="translate(100 100) scale(0.8047)"><g clip-path="url(#c)">${art}</g></g>`,
  ),
  // Android adaptive foreground: 108 dp canvas, 72 dp shown. The dollar keeps
  // its crop at the 72 dp edge and runs on into the bleed; the background
  // layer is Carbon (values/ic_launcher_background.xml).
  foreground: svg(
    `<g transform="translate(170.67 170.67) scale(0.6667)">${glyph}</g>`,
  ),
};

async function render(shape, size, file) {
  const out = join(ROOT, file);
  await sharp(Buffer.from(shapes[shape]), {
    density: Math.max(72, (72 * size) / 1024) * 4,
  })
    .resize(size, size)
    .png()
    .toFile(out);
  return out;
}

// The rounded icon centred on a canvas: splash screens and wide tiles.
async function centred(file, w, h, iconSize, background) {
  const icon = await sharp(Buffer.from(shapes.rounded), { density: 288 })
    .resize(iconSize, iconSize)
    .png()
    .toBuffer();
  await sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: icon, gravity: 'centre' }])
    .png()
    .toFile(join(ROOT, file));
}

// An .ico holding PNG images, one per size.
async function ico(shape, sizes, file) {
  const pngs = await Promise.all(
    sizes.map(s =>
      sharp(Buffer.from(shapes[shape]), { density: 288 })
        .resize(s, s)
        .png()
        .toBuffer(),
    ),
  );
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(s >= 256 ? 0 : s, e);
    header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(pngs[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  writeFileSync(join(ROOT, file), Buffer.concat([header, ...pngs]));
}

async function icns(file) {
  const dir = mkdtempSync(join(tmpdir(), 'bm-icon-'));
  const set = join(dir, 'icon.iconset');
  execFileSync('mkdir', [set]);
  for (const s of [16, 32, 128, 256, 512]) {
    for (const [scale, suffix] of [
      [1, ''],
      [2, '@2x'],
    ]) {
      await sharp(Buffer.from(shapes.mac), { density: 288 })
        .resize(s * scale, s * scale)
        .png()
        .toFile(join(set, `icon_${s}x${s}${suffix}.png`));
    }
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(ROOT, file)]);
  rmSync(dir, { recursive: true });
}

const web = 'packages/desktop-client/public';
const electron = 'packages/desktop-electron';
const appx = `${electron}/appx`;
const ios = 'packages/mobile-client/ios/App/App/Assets.xcassets';
const res = 'packages/mobile-client/android/app/src/main/res';

// Web app
writeFileSync(
  join(ROOT, web, 'brand-icon.svg'),
  shapes.rounded.replace(
    'width="1024" height="1024"',
    'width="512" height="512"',
  ) + '\n',
);
await render('rounded', 16, `${web}/favicon-16x16.png`);
await render('rounded', 32, `${web}/favicon-32x32.png`);
await ico('rounded', [16, 32, 48, 256], `${web}/favicon.ico`);
await render('square', 180, `${web}/apple-touch-icon.png`);
await render('rounded', 192, `${web}/android-chrome-192x192.png`);
await render('rounded', 512, `${web}/android-chrome-512x512.png`);
await render('square', 192, `${web}/maskable-192x192.png`);
await render('square', 512, `${web}/maskable-512x512.png`);
await render('rounded', 150, `${web}/mstile-150x150.png`);

// Electron: Linux and Windows use icon.png, macOS icon.icns
await render('rounded', 1024, `${electron}/icons/icon.png`);
await icns(`${electron}/icons/icon.icns`);

// Windows Store (appx) tiles
const appxScales = { 100: 1, 125: 1.25, 150: 1.5, 200: 2, 400: 4 };
for (const [name, base] of [
  ['Square44x44Logo', 44],
  ['Square150x150Logo', 150],
  ['LargeTile', 310],
  ['SmallTile', 71],
  ['StoreLogo', 50],
]) {
  await render('rounded', base, `${appx}/${name}.png`);
  for (const [scale, f] of Object.entries(appxScales)) {
    await render(
      'rounded',
      Math.round(base * f),
      `${appx}/${name}.scale-${scale}.png`,
    );
  }
}
for (const t of [16, 20, 24, 30, 32, 36, 40, 44, 48, 60, 64, 72, 80, 96, 256]) {
  for (const variant of ['', '.altform-unplated', '.altform-lightunplated']) {
    await render(
      'rounded',
      t,
      `${appx}/Square44x44Logo${variant}_targetsize-${t}.png`.replace(
        'Logo_',
        'Logo.',
      ),
    );
  }
}
for (const [name, w, h] of [
  ['Wide310x150Logo', 310, 150],
  ['SplashScreen', 620, 300],
]) {
  if (name === 'Wide310x150Logo') {
    await centred(`${appx}/${name}.png`, w, h, Math.round(h * 0.53));
  }
  for (const [scale, f] of Object.entries(appxScales)) {
    const [sw, sh] = [Math.round(w * f), Math.round(h * f)];
    await centred(
      `${appx}/${name}.scale-${scale}.png`,
      sw,
      sh,
      Math.round(sh * 0.53),
    );
  }
}

// iOS: App Store icon must be opaque; the splash is the icon on Carbon
await render('square', 1024, `${ios}/AppIcon.appiconset/AppIcon-512@2x.png`);
for (const f of [
  'splash-2732x2732.png',
  'splash-2732x2732-1.png',
  'splash-2732x2732-2.png',
]) {
  await centred(`${ios}/Splash.imageset/${f}`, 2732, 2732, 360, CARBON);
}

// Android
for (const [dir, s] of Object.entries({
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
})) {
  await render('rounded', s, `${res}/mipmap-${dir}/ic_launcher.png`);
  await render('round', s, `${res}/mipmap-${dir}/ic_launcher_round.png`);
  await render(
    'foreground',
    s * 2.25,
    `${res}/mipmap-${dir}/ic_launcher_foreground.png`,
  );
}
for (const [dir, w, h] of [
  ['drawable', 480, 320],
  ['drawable-land-mdpi', 480, 320],
  ['drawable-land-hdpi', 800, 480],
  ['drawable-land-xhdpi', 1280, 720],
  ['drawable-land-xxhdpi', 1600, 960],
  ['drawable-land-xxxhdpi', 1920, 1280],
  ['drawable-port-mdpi', 320, 480],
  ['drawable-port-hdpi', 480, 800],
  ['drawable-port-xhdpi', 720, 1280],
  ['drawable-port-xxhdpi', 960, 1600],
  ['drawable-port-xxxhdpi', 1280, 1920],
]) {
  await centred(
    `${res}/${dir}/splash.png`,
    w,
    h,
    Math.round(Math.min(w, h) * 0.2),
    CARBON,
  );
}

console.log('App icons written.');
