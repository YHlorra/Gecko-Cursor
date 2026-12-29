import cargoToml from '../../gecko-cursor/Cargo.toml?raw';
import readmeMd from '../../gecko-cursor/README.md?raw';
import mainRs from '../../gecko-cursor/src/main.rs?raw';
import paramsRs from '../../gecko-cursor/src/params.rs?raw';
import morphsRs from '../../gecko-cursor/src/morphs.rs?raw';
import stateRs from '../../gecko-cursor/src/state.rs?raw';
import kinematicsRs from '../../gecko-cursor/src/kinematics.rs?raw';
import rendererRs from '../../gecko-cursor/src/renderer.rs?raw';
import spriteSheetRs from '../../gecko-cursor/src/sprite_sheet.rs?raw';
import platformRs from '../../gecko-cursor/src/platform.rs?raw';
import trayRs from '../../gecko-cursor/src/tray.rs?raw';
import spriteExampleJson from '../../gecko-cursor/sprites/gecko_sheet.example.json?raw';
import releaseYml from '../../gecko-cursor/.github/workflows/release.yml?raw';
import windowsNsi from '../../gecko-cursor/packaging/windows/installer.nsi?raw';
import macosPlist from '../../gecko-cursor/packaging/macos/Info.plist?raw';

export interface RustProjectFile {
  path: string;
  label: string;
  role: string;
  language: 'toml' | 'rust' | 'json' | 'markdown' | 'yaml' | 'xml' | 'nsis';
  content: string;
}

export const RUST_PROJECT_FILES: RustProjectFile[] = [
  {
    path: 'gecko-cursor/README.md',
    label: 'README.md',
    role: 'GitHub 开源首页与直接下载说明',
    language: 'markdown',
    content: readmeMd,
  },
  {
    path: 'gecko-cursor/.github/workflows/release.yml',
    label: '.github/workflows/release.yml',
    role: '自动打包 Windows .exe / Setup 与 macOS .dmg',
    language: 'yaml',
    content: releaseYml,
  },
  {
    path: 'gecko-cursor/packaging/windows/installer.nsi',
    label: 'packaging/windows/installer.nsi',
    role: 'Windows 安装包脚本 (NSIS)',
    language: 'nsis',
    content: windowsNsi,
  },
  {
    path: 'gecko-cursor/packaging/macos/Info.plist',
    label: 'packaging/macos/Info.plist',
    role: 'macOS .app 菜单栏应用配置',
    language: 'xml',
    content: macosPlist,
  },
  {
    path: 'gecko-cursor/Cargo.toml',
    label: 'Cargo.toml',
    role: '依赖与 Release 体积配置',
    language: 'toml',
    content: cargoToml,
  },
  {
    path: 'gecko-cursor/src/main.rs',
    label: 'src/main.rs',
    role: '无黑框 GUI 入口、Ctrl+Shift+G 与恢复保护',
    language: 'rust',
    content: mainRs,
  },
  {
    path: 'gecko-cursor/src/platform.rs',
    label: 'src/platform.rs',
    role: '系统光标替换/还原、语义光标检测与多屏穿透',
    language: 'rust',
    content: platformRs,
  },
  {
    path: 'gecko-cursor/src/params.rs',
    label: 'src/params.rs',
    role: '3px 定位点、眼部防护与描边参数表',
    language: 'rust',
    content: paramsRs,
  },
  {
    path: 'gecko-cursor/src/state.rs',
    label: 'src/state.rs',
    role: '行为状态机、1:1 鼻尖跟随与打字自动淡隐',
    language: 'rust',
    content: stateRs,
  },
  {
    path: 'gecko-cursor/src/kinematics.rs',
    label: 'src/kinematics.rs',
    role: '240Hz 弹簧动力学与惯性肥尾',
    language: 'rust',
    content: kinematicsRs,
  },
  {
    path: 'gecko-cursor/src/renderer.rs',
    label: 'src/renderer.rs',
    role: '8 品系程序化绘制与 3 种描边',
    language: 'rust',
    content: rendererRs,
  },
  {
    path: 'gecko-cursor/src/morphs.rs',
    label: 'src/morphs.rs',
    role: '8 种真实豹纹守宫品系配色',
    language: 'rust',
    content: morphsRs,
  },
  {
    path: 'gecko-cursor/src/tray.rs',
    label: 'src/tray.rs',
    role: '系统托盘菜单',
    language: 'rust',
    content: trayRs,
  },
  {
    path: 'gecko-cursor/src/sprite_sheet.rs',
    label: 'src/sprite_sheet.rs',
    role: '外部精灵图帧缓存',
    language: 'rust',
    content: spriteSheetRs,
  },
  {
    path: 'gecko-cursor/sprites/gecko_sheet.example.json',
    label: 'sprites/gecko_sheet.example.json',
    role: '精灵图布局示例',
    language: 'json',
    content: spriteExampleJson,
  },
];
