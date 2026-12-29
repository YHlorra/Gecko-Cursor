import type { GeckoShareState } from '../gecko/morphs';
import type { Host, PhotoAction } from './host';

type LaunchOptions = {miniToolEnv?: {buildVersion?: number | string}};
type Rect = {bottom?: number; top?: number; width?: number; height?: number};
type Method<T> = (args?: Record<string, unknown>) => Promise<T>;
interface MiniTool {
  getLaunchOptions?: Method<LaunchOptions>;
  getWindowInfo?: Method<{safeArea?: Rect; menuButtons?: Record<string, Rect>; windowHeight?: number}>;
  saveMediaToPhotosAlbum?: Method<{results?: {errCode: number}[]}>;
  saveImageToPhotosAlbum?: Method<unknown>;
  postNote?: Method<unknown>;
  share?: Method<unknown>;
  setStorage?: Method<unknown>;
  getStorage?: Method<{data?: string | null}>;
}
interface Xhs {
  launchOptions?: LaunchOptions;
  miniTool?: MiniTool;
}
declare global { interface Window { xhs?: Xhs } }

export function clientVersion(options?: LaunchOptions) {
  const raw = options?.miniToolEnv?.buildVersion;
  if (!/^[1-9]\d{6,}$/.test(String(raw)) || !Number.isSafeInteger(Number(raw))) return 0;
  return Math.floor(Number(raw) / 1000);
}

// A missing or older bridge must never block the local pet, including on an SDK timeout.
async function bounded<T>(request: Promise<T>, ms = 1800): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('客户端未响应，请稍后重试')), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function versionOf(xhs: Xhs) {
  const sync = clientVersion(xhs.launchOptions);
  if (sync || !xhs.miniTool?.getLaunchOptions) return sync;
  try {
    return clientVersion(await bounded(xhs.miniTool.getLaunchOptions()));
  } catch {
    return 0;
  }
}

const storageKey = 'gecko.pet.v1';
export async function createXhsHost(xhs: Xhs = window.xhs || {}): Promise<Host> {
  const tool = xhs.miniTool;
  const version = await versionOf(xhs);
  const actions: PhotoAction[] = [];
  const host: Host = {actions};
  if (!tool) return host;

  if (version >= 9460 && tool.setStorage && tool.getStorage) {
    host.load = async () => {
      const {data} = await bounded(tool.getStorage!({key: storageKey}));
      return data ? JSON.parse(data) : null;
    };
    host.persist = async (pet: GeckoShareState) => {
      await bounded(tool.setStorage!({key: storageKey, data: JSON.stringify(pet)}));
    };
  }
  if (version >= 9490 && tool.getWindowInfo) {
    host.insets = async () => {
      const info = await bounded(tool.getWindowInfo!());
      let top = info.safeArea?.top || 0;
      for (const rect of Object.values(info.menuButtons || {})) {
        if (rect && rect.width && rect.height && rect.bottom) top = Math.max(top, rect.bottom);
      }
      const bottom = info.windowHeight && info.safeArea?.bottom ?
        Math.max(0, info.windowHeight - info.safeArea.bottom) : 0;
      return {top: Math.ceil(top), bottom: Math.ceil(bottom)};
    };
  }
  const media = version >= 9560 && tool.saveMediaToPhotosAlbum;
  if (media || (version >= 9420 && tool.saveImageToPhotosAlbum)) {
    actions.push({
      id: 'save', label: '保存到相册',
      async run(filePath) {
        if (media) {
          const {results} = await tool.saveMediaToPhotosAlbum!({items: [{type: 'image', filePath}]});
          if (results?.[0]?.errCode !== 0) throw new Error('图片未保存，请检查相册权限和存储空间');
        } else {
          await tool.saveImageToPhotosAlbum!({filePath});
        }
        return '已保存到相册';
      },
    });
  }
  if (tool.postNote) {
    actions.push({
      id: 'post', label: '发笔记',
      async run(url, type, pet) {
        await tool.postNote!({
          title: (pet.petName + (type === 'card' ? '的领养证' : '的表情贴纸')).slice(0, 20),
          pageType: 'photo_publish', mediaInfo: {image_resources: [{url}]},
        });
        return '发布结果请在小红书中查看';
      },
    });
  }
  if (version >= 9530 && tool.share) {
    actions.push({
      id: 'share', label: '分享给好友',
      async run(image) {
        await tool.share!({type: 'image', image_resource: image});
        // A successful response can also mean the user cancelled.
        return '';
      },
    });
  }
  return host;
}

export function describeFailure(error: unknown): string {
  const code = (error as {errCode?: number} | null)?.errCode;
  if (code === 20001) return '相册权限未开启，仍可查看作品';
  if (code === 15502) return '请在小红书全屏模式中分享';
  if (code === 15503) return '今日分享次数已达上限';
  return error instanceof Error ? error.message : '未完成操作，请稍后重试';
}
