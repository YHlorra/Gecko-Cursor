// Distribution is controlled at build time. Shared URLs may only change the pet.
export const repository = 'https://github.com/YHlorra/Gecko-Cursor';
export const releasesUrl = repository + '/releases';
export function desktopAssets(published = '') {
  const platforms = published.split(',').map(value => value.trim());
  return [
    { key: 'win', label: 'Windows 免安装版 · x64', file: 'GeckoCursor-Windows-Portable.exe' },
    { key: 'setup', label: 'Windows 安装版 · x64', file: 'GeckoCursor-Windows-Setup.exe' },
    { key: 'mac', label: 'macOS 通用版 · 试用', file: 'GeckoCursor-macOS.dmg' },
  ].filter(asset => platforms.includes(asset.key) || platforms.includes(asset.file)).map(asset => ({
    ...asset, href: releasesUrl + '/latest/download/' + asset.file,
  }));
}
