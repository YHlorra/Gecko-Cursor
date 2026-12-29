# 🦎 蜜橘守宫 Gecko Cursor

开源、超轻量的电脑桌面守宫光标应用——**下载双击直接运行，无需安装任何运行环境**。

---

## 直接下载使用

前往右侧 **[Releases 页面](../../releases/latest)** 下载对应版本：

| 系统 | 下载文件 | 使用方式 |
| --- | --- | --- |
| **Windows（免安装推荐）** | `GeckoCursor-Windows-Portable.exe` | 下载后直接双击，鼠标立刻变成小守宫（无黑框窗口） |
| **Windows（安装版）** | `GeckoCursor-Windows-Setup.exe` | 双击安装，自动创建桌面快捷方式与卸载程序 |
| **macOS** | `GeckoCursor-macOS.dmg` | 打开后将 `GeckoCursor.app` 拖入「应用程序」双击运行 |

> **macOS 首次启动**：在 `系统设置 → 隐私与安全性 → 辅助功能 / 输入监控` 中勾选 `GeckoCursor` 即可跟随鼠标。

---

## 使用与还原

- **`Ctrl + Shift + G`**：随时一键切回系统箭头 / 守宫光标。
- **系统托盘右键**（Windows 右下角 / macOS 顶部菜单栏）：切换 8 种守宫品系、描边样式（无边 / 柔边 / 贴纸边）、尺寸或隐藏。
- **安全还原**：点击托盘「退出并恢复系统鼠标」或程序关闭时，Windows 系统鼠标指针会自动 100% 恢复原样。

---

## 交互一览

| 操作 | 守宫反应 |
| --- | --- |
| 移动 / 悬停链接 / 拖拽 / 等待 | 爬行 / 抬爪锁定 / 咬住拔河 / 追尾转圈 |
| 键盘打字 | 前爪交替拍打，连续打字 1.5s 自动淡隐不挡字 |
| 左键 / 右键 / 中键 / 滚轮 | 拍爪舔鼻 / 歪头 / 趴低抖尾尖 / 上下爬行 |
| 轻晃 / 猛甩 / 静止 6.5s | 眯眼冒爱心 / 翻肚皮晕乎 / 卷尾休眠 |

---

<details>
<summary>开发者说明：本地编译与自动发版</summary>

本项目使用纯 Rust 编写（`winit` + `softbuffer` + `tiny-skia`），编译产物仅约 2~3 MB，不依赖 WebView2 或额外运行库。

```bash
# 本地开发运行
cargo run --release

# 推送版本标签，GitHub Actions 自动构建 Windows (.exe / Setup) 与 macOS (.dmg)
git tag v1.0.0
git push origin v1.0.0
```

</details>

## 开源协议

MIT License
