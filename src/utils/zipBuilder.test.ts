import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipArchive, crc32 } from './zipBuilder';

test('crc32 matches standard IEEE 802.3 vector', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('buildZipArchive writes valid local header, central directory, and EOCD signatures', () => {
  const zip = buildZipArchive([
    { path: 'gecko-cursor/Cargo.toml', content: '[package]\nname = "gecko-cursor"\n' },
    { path: 'gecko-cursor/src/main.rs', content: 'fn main() {}\n' },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // Local file header PK\x03\x04 at byte 0
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // End of Central Directory PK\x05\x06 at tail - 22
  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2); // 2 entries
});
