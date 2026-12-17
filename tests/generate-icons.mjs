import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const outputDir = path.resolve(import.meta.dirname, '..', 'icons');
const COLOR = {
  amber: [237, 185, 77],
  amberLight: [255, 214, 123],
  ink: [25, 48, 38],
  white: [255, 255, 255]
};

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function mix(base, top, alpha) {
  return [
    base[0] + (top[0] - base[0]) * alpha,
    base[1] + (top[1] - base[1]) * alpha,
    base[2] + (top[2] - base[2]) * alpha
  ];
}

function insideRoundedRect(x, y, radius) {
  if (x < 0 || y < 0 || x > 1 || y > 1) return false;
  const dx = Math.max(radius - x, 0, x - (1 - radius));
  const dy = Math.max(radius - y, 0, y - (1 - radius));
  return dx * dx + dy * dy <= radius * radius;
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lengthSquared = abx * abx + aby * aby;
  const t = lengthSquared ? clamp(((px - ax) * abx + (py - ay) * aby) / lengthSquared) : 0;
  const x = ax + abx * t;
  const y = ay + aby * t;
  return Math.hypot(px - x, py - y);
}

function renderSample(x, y, maskable) {
  const rounded = maskable || insideRoundedRect(x, y, 0.22);
  if (!rounded) return [0, 0, 0, 0];

  let color = COLOR.amber;

  const glowDistance = Math.hypot(x - 0.92, y - 0.02);
  if (glowDistance < 0.34) {
    const glow = clamp((0.34 - glowDistance) / 0.045);
    color = mix(color, COLOR.amberLight, glow * 0.55);
    color = mix(color, COLOR.white, 0.18);
  }

  const stroke = 0.047;
  const lines = [
    [0.29, 0.24, 0.5, 0.47],
    [0.71, 0.24, 0.5, 0.47],
    [0.5, 0.47, 0.5, 0.76],
    [0.3, 0.51, 0.7, 0.51],
    [0.3, 0.63, 0.7, 0.63]
  ];
  const symbolDistance = Math.min(...lines.map((line) => segmentDistance(x, y, ...line)));
  if (symbolDistance <= stroke) {
    const coverage = clamp((stroke + 0.006 - symbolDistance) / 0.012, 0, 1);
    color = mix(color, COLOR.ink, coverage);
  }

  const badgeCenterX = 0.79;
  const badgeCenterY = 0.79;
  const badgeDistance = Math.hypot(x - badgeCenterX, y - badgeCenterY);
  if (badgeDistance <= 0.095) {
    const coverage = clamp((0.095 + 0.006 - badgeDistance) / 0.012, 0, 1);
    color = mix(color, COLOR.ink, coverage);
  }
  if (badgeDistance <= 0.055) {
    const coverage = clamp((0.055 + 0.006 - badgeDistance) / 0.012, 0, 1);
    color = mix(color, COLOR.amber, coverage);
  }

  return [...color, 255];
}

function renderIcon(size, maskable = false) {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = 3;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const sample = renderSample(
            (px + (sx + 0.5) / samples) / size,
            (py + (sy + 0.5) / samples) / size,
            maskable
          );
          const alpha = sample[3] / 255;
          r += sample[0] * alpha;
          g += sample[1] * alpha;
          b += sample[2] * alpha;
          a += alpha;
        }
      }
      const offset = (py * size + px) * 4;
      const alphaAverage = a / (samples * samples);
      pixels[offset] = Math.round(a ? r / a : 0);
      pixels[offset + 1] = Math.round(a ? g / a : 0);
      pixels[offset + 2] = Math.round(a ? b / a : 0);
      pixels[offset + 3] = Math.round(alphaAverage * 255);
    }
  }
  return encodePng(size, size, pixels);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

await mkdir(outputDir, { recursive: true });
await writeFile(path.join(outputDir, 'icon-180.png'), renderIcon(180, false));
await writeFile(path.join(outputDir, 'icon-192.png'), renderIcon(192, false));
await writeFile(path.join(outputDir, 'icon-512.png'), renderIcon(512, false));
await writeFile(path.join(outputDir, 'icon-maskable-512.png'), renderIcon(512, true));
console.log('Generated PWA icons in', outputDir);
