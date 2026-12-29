import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GITHUB_REPO_PLACEHOLDER,
  normalizeGitHubRepoSlug,
  resolveGitHubLinks,
} from './desktopRelease';

test('normalizeGitHubRepoSlug extracts clean owner/repo from slugs and full GitHub URLs', () => {
  assert.equal(normalizeGitHubRepoSlug('alice/gecko-cursor'), 'alice/gecko-cursor');
  assert.equal(
    normalizeGitHubRepoSlug('https://github.com/alice/gecko-cursor/releases/latest'),
    'alice/gecko-cursor',
  );
  assert.equal(normalizeGitHubRepoSlug('https://github.com/alice/gecko-cursor.git'), 'alice/gecko-cursor');
  assert.equal(normalizeGitHubRepoSlug('javascript:alert(1)'), null);
  assert.equal(normalizeGitHubRepoSlug('invalid'), null);
});

test('resolveGitHubLinks prioritizes URL query over stored and env slugs and builds release URLs', () => {
  const fromQuery = resolveGitHubLinks('?repo=bob/my-gecko', 'alice/old', 'env/repo');
  assert.equal(fromQuery.isConfigured, true);
  assert.equal(fromQuery.repoSlug, 'bob/my-gecko');
  assert.equal(fromQuery.releasesUrl, 'https://github.com/bob/my-gecko/releases/latest');
  assert.equal(
    fromQuery.windowsPortableUrl,
    'https://github.com/bob/my-gecko/releases/latest/download/GeckoCursor-Windows-Portable.exe',
  );
  assert.equal(
    fromQuery.macosDmgUrl,
    'https://github.com/bob/my-gecko/releases/latest/download/GeckoCursor-macOS.dmg',
  );

  const fallback = resolveGitHubLinks('', null, null);
  assert.equal(fallback.isConfigured, false);
  assert.equal(fallback.repoSlug, DEFAULT_GITHUB_REPO_PLACEHOLDER);
});
