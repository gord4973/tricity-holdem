'use strict';
// Real CD+G packet renderer (300x216, 16-color) for MP3+G karaoke.
(() => {
const W = 300, H = 216;
function CdgPlayer(canvas) {
  this.canvas = canvas; this.ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  this.img = this.ctx.createImageData(W, H);
  this.pal = new Array(16).fill(0).map(() => [0, 0, 0]);
  this.pix = new Uint8Array(W * H);
  this.packets = [];
  this.i = 0;
}
CdgPlayer.prototype.load = function (buf) {
  const u = new Uint8Array(buf), n = Math.floor(u.length / 24);
  this.packets = [];
  for (let i = 0; i < n; i++) this.packets.push(u.subarray(i * 24, i * 24 + 24));
  this.i = 0; this.pix.fill(0); this.draw();
};
CdgPlayer.prototype.sync = function (seconds) {
  const target = Math.floor(seconds * 300); // 300 packets/sec
  if (target < this.i) { this.i = 0; this.pix.fill(0); }
  while (this.i < target && this.i < this.packets.length) this.packet(this.packets[this.i++]);
  this.draw();
};
CdgPlayer.prototype.packet = function (p) {
  if ((p[0] & 0x3f) !== 0x09) return;
  const inst = p[1] & 0x3f, d = p.subarray(4, 20);
  if (inst === 1) { const col = d[0] & 0x0f; this.pix.fill(col); }
  else if (inst === 2) { const col = d[0] & 0x0f; for (let i = 0; i < this.pix.length; i++) if (this.pix[i] !== col) this.pix[i] = col; }
  else if (inst === 30 || inst === 31) {
    for (let i = 0; i < 8; i++) {
      const v = ((d[i * 2] & 0x3f) << 6) | (d[i * 2 + 1] & 0x3f);
      const r = (v >> 8) & 0x0f, g = (v >> 4) & 0x0f, b = v & 0x0f;
      this.pal[(inst === 31 ? 8 : 0) + i] = [r * 17, g * 17, b * 17];
    }
  } else if (inst === 6 || inst === 38) {
    const color0 = d[0] & 0x0f, color1 = d[1] & 0x0f, row = d[2] & 0x1f, col = d[3] & 0x3f;
    for (let y = 0; y < 12; y++) for (let x = 0; x < 6; x++) {
      const bit = (d[4 + y] >> (5 - x)) & 1;
      let c = bit ? color1 : color0;
      const px = col * 6 + x, py = row * 12 + y;
      if (px < W && py < H) {
        const idx = py * W + px;
        this.pix[idx] = inst === 38 ? (this.pix[idx] ^ (bit ? color1 : color0)) : c;
      }
    }
  }
};
CdgPlayer.prototype.draw = function () {
  const d = this.img.data;
  for (let i = 0; i < this.pix.length; i++) { const c = this.pal[this.pix[i]] || [0, 0, 0]; const o = i * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; }
  this.ctx.putImageData(this.img, 0, 0);
};
window.CdgPlayer = CdgPlayer;
})();
