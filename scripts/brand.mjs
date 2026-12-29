// Package the generated transparent artwork. Only required when changing the brand.
// Run from the repo root with Sharp installed in .work/brand-tools or on NODE_PATH.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
const sharp = createRequire(resolve('.work/brand-tools/package.json'))('sharp');
const master = sharp('branding/GeckoCursor.png');
const info = await master.metadata();
if (!info.hasAlpha || info.width !== info.height) throw new Error('Expected square RGBA artwork');
const dest = resolve('gecko-cursor/brand');
mkdirSync(dest, {recursive:true});
mkdirSync('.work', {recursive:true});
const save = (name, bytes) => writeFileSync(join(dest,name), bytes);

const png = new Map();
for (const size of [16,24,32,48,64,128,256,512,1024]) {
  png.set(size, await master.clone().resize(size).png({compressionLevel:9}).toBuffer());
}
save('tray.png', png.get(32));
save('GeckoCursor.png', png.get(512));
save('logo.webp', await master.clone().resize(144).webp({quality:78, alphaQuality:90, effort:6}).toBuffer());

const sizes = [16,24,32,48,64,128,256];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
const windows = sizes.map((n,i) => {
  const data = png.get(n);
  const entry = 6 + i * 16;
  header[entry] = header[entry+1] = n % 256;
  header.writeUInt16LE(1,entry+4);
  header.writeUInt16LE(32,entry+6);
  header.writeUInt32LE(data.length,entry+8);
  header.writeUInt32LE(offset,entry+12);
  offset += data.length;
  return data;
});
save('GeckoCursor.ico', Buffer.concat([header,...windows]));

function chunk(id, data) {
  const buf = Buffer.alloc(8);
  buf.write(id);
  buf.writeUInt32BE(8 + data.length,4);
  return Buffer.concat([buf,data]);
}
const icons = {icp4:16, icp5:32, icp6:64, ic07:128, ic08:256, ic09:512, ic10:1024};
save('GeckoCursor.icns', chunk('icns', Buffer.concat(
  Object.entries(icons).map(([type, n]) => chunk(type, png.get(n))))));

const work = mkdtempSync(resolve('.work/brand-art-'));
try {
  execFileSync('cargo', ['run','--locked','--example','tray_symbols','--',work],
    {cwd:'gecko-cursor',stdio:'inherit'});
  for (const name of ['eye', 'dice', 'cursor', 'sticker']) {
    save(name+'.png', await sharp(join(work, name+'.svg'), {density:144}).resize(16).png().toBuffer());
  }
} finally {
  rmSync(work, {recursive:true, force:true});
}
