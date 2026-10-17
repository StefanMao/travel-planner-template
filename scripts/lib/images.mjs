// 圖片：縮小（最長邊 1200px）、轉 WebP、base64 內嵌。缺圖時回傳 null，由模板顯示 CSS 佔位圖。
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const MAX_EDGE = 1200;
const QUALITY = 74;
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif' };

/** 從資料中找出所有圖片的 src（任何含 src 的 image 物件） */
export function collectImageSrcs(data) {
  const out = new Set();
  const walk = (n) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object') {
      if (typeof n.src === 'string') out.add(n.src);
      Object.values(n).forEach(walk);
    }
  };
  walk(data);
  return [...out].sort();
}

let sharpMod = null;
async function loadSharp() {
  if (sharpMod !== null) return sharpMod;
  try {
    sharpMod = (await import('sharp')).default;
  } catch {
    sharpMod = false;
  }
  return sharpMod;
}

/**
 * 處理全部圖片，回傳 Map<src, dataUri|null>
 */
export async function processImages(tripDir, srcs, warnings) {
  const sharp = await loadSharp();
  const map = new Map();
  const stats = [];
  for (const src of srcs) {
    const safe = path.normalize(src).replace(/^(\.\.(\/|\\|$))+/, '');
    const file = path.join(tripDir, 'images', safe);
    if (!existsSync(file)) {
      warnings.push(`找不到圖片 images/${src}，將顯示佔位圖`);
      map.set(src, null);
      continue;
    }
    try {
      if (sharp) {
        const buf = await sharp(file)
          .rotate()
          .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: QUALITY, effort: 4 })
          .toBuffer();
        map.set(src, `data:image/webp;base64,${buf.toString('base64')}`);
        stats.push({ src, bytes: buf.length });
      } else {
        const ext = path.extname(file).toLowerCase();
        const raw = readFileSync(file);
        if (raw.length > 1.5 * 1024 * 1024) {
          warnings.push(`未安裝 sharp，且 images/${src} 超過 1.5MB，改顯示佔位圖。請執行 npm install。`);
          map.set(src, null);
        } else {
          warnings.push(`未安裝 sharp，images/${src} 未壓縮直接內嵌。`);
          map.set(src, `data:${MIME[ext] ?? 'application/octet-stream'};base64,${raw.toString('base64')}`);
          stats.push({ src, bytes: raw.length });
        }
      }
    } catch (err) {
      warnings.push(`圖片 images/${src} 無法讀取（${err.message}），將顯示佔位圖`);
      map.set(src, null);
    }
  }
  return { map, stats };
}
