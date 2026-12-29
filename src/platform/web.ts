import { adoptionCode, buildShareQuery } from '../gecko/morphs';
import type { Host } from './host';

const local = location.protocol === 'file:';

export const webHost: Host = {
  actions: [
    {
      id: 'save', label: '保存图片',
      async run(image, type, pet) {
        const link = document.createElement('a');
        link.href = image;
        link.download = (pet.petName || 'Gecko') + '-' + type + '.png';
        link.click();
        return '';
      },
    },
    {
      id: 'copy', label: local ? '复制领养码' : '复制同款链接',
      async run(_image, _type, pet) {
        try {
          await navigator.clipboard.writeText(local ? adoptionCode(pet.morphId, pet.seed) :
            location.origin + location.pathname + buildShareQuery(pet, false));
        } catch {
          throw new Error(local ? '领养码 ' + adoptionCode(pet.morphId, pet.seed) : '复制未完成，可直接复制地址栏中的链接');
        }
        return local ? '已复制领养码' : '已复制同款链接';
      },
    },
  ],
};
