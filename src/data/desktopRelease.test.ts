import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopAssets, releasesUrl, repository } from './desktopRelease';

test('distribution links are pinned to Gecko Cursor, no visitor or query override', () => {
  assert.equal(repository, 'https://github.com/YHlorra/Gecko-Cursor');
  assert.equal(releasesUrl, repository + '/releases');
  assert.deepEqual(desktopAssets('?repo=other/user'), []);
});

test('only verified, explicitly enabled release assets may have download buttons', () => {
  assert.deepEqual(desktopAssets(), []);
  assert.deepEqual(desktopAssets('win,mac').map(a => a.href), [
    releasesUrl + '/latest/download/GeckoCursor-Windows-Portable.exe',
    releasesUrl + '/latest/download/GeckoCursor-macOS.dmg',
  ]);
});

test('Pages accepts exact uploaded filenames, ignoring source archives, lookalikes and duplicates', () => {
  const files = ['GeckoCursor-macOS.dmg','GeckoCursor-Windows-Setup.exe','GeckoCursor.html',
    'GeckoCursor-Windows-Setup.exe','GeckoCursor-Windows-Portable.exe.zip','Source code.zip'];
  assert.deepEqual(desktopAssets(files.join(',')).map(a => a.key), ['setup','mac']);
});
