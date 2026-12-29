export interface GitHubReleaseLinks {
  repoSlug: string;
  isConfigured: boolean;
  repoUrl: string;
  releasesUrl: string;
  windowsPortableUrl: string;
  windowsSetupUrl: string;
  macosDmgUrl: string;
}

const REPO_SLUG_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const STORAGE_KEY = 'gecko_cursor_github_repo';
export const DEFAULT_GITHUB_REPO_PLACEHOLDER = 'gecko-cursor/gecko-cursor';

/**
 * Normalizes a user-supplied GitHub repo slug or URL into `owner/repo`, or returns null if invalid.
 */
export function normalizeGitHubRepoSlug(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;

  cleaned = cleaned
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\/(releases|issues|actions|tree|blob)(\/.*)?$/i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  if (!REPO_SLUG_PATTERN.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Resolves GitHub repository & direct Releases download links from URL query (`?repo=owner/repo`),
 * persisted preference, or `VITE_GITHUB_REPO` env var.
 */
export function resolveGitHubLinks(
  search: string,
  storedSlug?: string | null,
  envSlug?: string | null,
): GitHubReleaseLinks {
  const params = new URLSearchParams(search);
  const fromQuery = normalizeGitHubRepoSlug(params.get('repo'));
  const fromStored = normalizeGitHubRepoSlug(storedSlug);
  const fromEnv = normalizeGitHubRepoSlug(envSlug);

  const resolved = fromQuery ?? fromStored ?? fromEnv;
  const repoSlug = resolved ?? DEFAULT_GITHUB_REPO_PLACEHOLDER;
  const repoUrl = `https://github.com/${repoSlug}`;
  const releasesUrl = `${repoUrl}/releases/latest`;

  return {
    repoSlug,
    isConfigured: resolved !== null,
    repoUrl,
    releasesUrl,
    windowsPortableUrl: `${releasesUrl}/download/GeckoCursor-Windows-Portable.exe`,
    windowsSetupUrl: `${releasesUrl}/download/GeckoCursor-Windows-Setup.exe`,
    macosDmgUrl: `${releasesUrl}/download/GeckoCursor-macOS.dmg`,
  };
}

export function loadStoredGitHubRepo(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveStoredGitHubRepo(slug: string | null): void {
  try {
    if (slug) {
      window.localStorage.setItem(STORAGE_KEY, slug);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage in embedded mobile webviews
  }
}
