import type { GeckoShareState } from '../gecko/morphs';
import type { Picture } from '../gecko/cardExporter';

export interface PhotoAction {
  id: 'save' | 'share' | 'post' | 'copy';
  label: string;
  run: (image: string, type: Picture, pet: GeckoShareState) => Promise<string>;
}

export interface Host {
  actions: PhotoAction[];
  load?: () => Promise<unknown>;
  persist?: (pet: GeckoShareState) => Promise<void>;
  insets?: () => Promise<{ top: number; bottom: number }>;
}
