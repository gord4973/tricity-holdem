'use strict';
// Minimal PNG icons for TriCity Club guest and host PWAs.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type), len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function png(size, paint) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = paint(x, y, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function paint(host) {
  return (x, y, s) => {
    const nx = (x + 0.5) / s - 0.5, ny = (y + 0.5) / s - 0.5;
    const d = Math.hypot(nx, ny);
    if (d > 0.48) return [0, 0, 0, 0];
    let r = 12, g = 8, b = 22;
    // twin doors
    const door = (cx, col) => {
      if (Math.abs(nx - cx) < 0.13 && ny > -0.08 && ny < 0.28) return col;
      return null;
    };
    const L = door(-0.16, host ? [240, 180, 40] : [255, 90, 180]);
    const R = door(0.16, [60, 210, 230]);
    if (L) return [...L, 255];
    if (R) return [...R, 255];
    if (ny < -0.18 && ny > -0.32 && Math.abs(nx) < 0.28) return [255, 230, 160, 255];
    if (d > 0.44) return [212, 168, 64, 255];
    return [r, g, b, 255];
  };
}
const out = path.join(__dirname, '..', 'public');
for (const [host, name] of [[false, 'guest'], [true, 'host']]) {
  for (const size of [180, 192, 512]) {
    const buf = png(size, paint(host));
    const file = size === 180 ? `apple-touch-icon-club-${name}.png` : `icon-club-${name}-${size}.png`;
    fs.writeFileSync(path.join(out, file), buf);
  }
}
console.log('club icons written');
