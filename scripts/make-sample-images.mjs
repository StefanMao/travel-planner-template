// 產生範例行程用的抽象插圖（全部為程式繪製，無版權疑慮）。
// 只在需要重建 examples/tokyo-sample/images/ 時執行：node scripts/make-sample-images.mjs
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'examples/tokyo-sample/images');

const scenes = {
  'cover.jpg': `
    <rect width="1800" height="1200" fill="#f1e4cf"/>
    <circle cx="1280" cy="430" r="230" fill="#d9774f"/>
    <path d="M0 760 Q300 690 600 760 T1200 760 T1800 760 V1200 H0Z" fill="#b8c4a6"/>
    <path d="M0 880 Q300 820 600 880 T1200 880 T1800 880 V1200 H0Z" fill="#7f9277"/>
    <path d="M0 1010 Q300 960 600 1010 T1200 1010 T1800 1010 V1200 H0Z" fill="#4f6150"/>
    <g fill="#9c3f26"><rect x="360" y="420" width="380" height="34"/><rect x="390" y="490" width="320" height="22"/>
    <rect x="430" y="440" width="34" height="420"/><rect x="636" y="440" width="34" height="420"/></g>`,
  'hotel.jpg': `
    <rect width="1800" height="1200" fill="#efe6d6"/>
    <rect x="420" y="260" width="960" height="760" fill="#c9b79c"/>
    ${Array.from({ length: 4 }, (_, r) => Array.from({ length: 5 }, (_, c) => `<rect x="${480 + c * 180}" y="${320 + r * 170}" width="120" height="110" fill="#f6efe2"/>`).join('')).join('')}
    <rect x="0" y="1020" width="1800" height="180" fill="#8a9a7b"/>`,
  'asakusa.jpg': `
    <rect width="1800" height="1200" fill="#f4e9d8"/>
    <rect x="300" y="300" width="1200" height="90" fill="#7a2e1f"/>
    <rect x="380" y="390" width="90" height="700" fill="#a8432a"/><rect x="1330" y="390" width="90" height="700" fill="#a8432a"/>
    <ellipse cx="900" cy="640" rx="190" ry="250" fill="#c8402b"/>
    <rect x="760" y="380" width="280" height="30" fill="#2f2622"/><rect x="760" y="870" width="280" height="30" fill="#2f2622"/>
    <rect x="0" y="1090" width="1800" height="110" fill="#d8c7ab"/>`,
  'kamakura.jpg': `
    <rect width="1800" height="1200" fill="#e9ece2"/>
    <circle cx="900" cy="360" r="150" fill="#6f8571"/>
    <path d="M600 1100 Q600 560 900 520 Q1200 560 1200 1100Z" fill="#5d7563"/>
    <ellipse cx="900" cy="980" rx="360" ry="120" fill="#4d6353"/>
    <rect x="0" y="1100" width="1800" height="100" fill="#c9c2ad"/>`,
};

for (const [name, inner] of Object.entries(scenes)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1200">${inner}</svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toFile(path.join(OUT, name));
  console.log('已產生', name);
}
