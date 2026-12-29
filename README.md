<h1 align="center"><img src="gecko-cursor/brand/logo.webp" width="50" height="50" alt=""> Gecko Cursor</h1>

<p align="center">
  <strong><a href="https://yhlorra.github.io/Gecko-Cursor/">点这里直接玩 · 手机和电脑都能打开</a></strong><br>
  <a href="https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-Windows-Portable.exe">Windows 免安装</a>　·　<a href="https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-macOS.dmg">Mac 试用</a>　·　<a href="https://github.com/YHlorra/Gecko-Cursor/releases/latest">全部下载</a>
</p>

<p align="center">滑一下，它追着你的指尖跑。双击，它会歪头看你。</p>

<p align="center">
  <a href="https://yhlorra.github.io/Gecko-Cursor/"><img src="docs/images/meet-gecko.gif" width="560" alt="点图试玩。小蜜橘被摸摸后冒出爱心，芝麻汤圆歪头、趴下睡觉。"></a>
</p>

## 想领哪一只？

[小蜜橘](https://yhlorra.github.io/Gecko-Cursor/?m=tangerine&seed=1024)　·　[芝麻汤圆](https://yhlorra.github.io/Gecko-Cursor/?m=super_snow&seed=1024)　·　[布丁酱](https://yhlorra.github.io/Gecko-Cursor/?m=bell_albino&seed=1024)

1. **点一个名字直接玩。** 在沙地上滑动，长按看它抖尾巴。试试「摸摸」「翻肚皮」和「哄睡」。
2. **给它取名。** 点昵称就能改名。可以从 8 种品系里选，也可以点「随机盲盒」。
3. **带一张图走。** 点「生成领养证」或「透明贴纸」→「保存图片」。想让朋友也玩到这只？点「复制同款链接」，链接里会带上昵称。

**在小红书看到了领养码？** 打开[网页版](https://yhlorra.github.io/Gecko-Cursor/)，点「我的守宫」右边的编号，输入领养证右上角的码，再点「找回守宫」。试试 `5-1024`，就能找到下面这只超级雪花。

<p align="center">
  <a href="https://yhlorra.github.io/Gecko-Cursor/?m=super_snow&amp;seed=1024"><img src="docs/images/adoption.png" width="225" alt="芝麻汤圆的领养证，领养码 5-1024，点图领养同款"></a><br>
  <a href="https://yhlorra.github.io/Gecko-Cursor/?m=super_snow&amp;seed=1024">领养芝麻汤圆</a>
</p>

## 想让它陪你用电脑？

网页版只在页面里活动。装到桌面后，守宫会跟着鼠标走，打字时还会用前爪拍键盘。[看看桌面版的 8 种花色](docs/images/desktop.png)

| 你想怎么玩 | 点这里下载 | 打开方式 |
| --- | --- | --- |
| Windows 上先试试 | [免安装版](https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-Windows-Portable.exe) | x64，双击 `.exe` |
| Windows 上经常用 | [安装版](https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-Windows-Setup.exe) | x64，安装后从开始菜单打开 |
| Mac 上试用 | [通用版](https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-macOS.dmg) | macOS 12 及以上，打开 `.dmg`，把应用拖进「应用程序」 |
| 电脑断网也能玩 | [离线网页](https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor.html) | 用浏览器打开 `GeckoCursor.html` |

直接点表里的链接就行。`Source code` 和 `Code → Download ZIP` 是源码，玩的时候用不到。如果小红书内打不开，可以复制链接到系统浏览器。

**Windows 启动后，常用鼠标指针会变成小圆点。** 按 `Ctrl + Shift + G` 切回系统箭头，守宫仍会跟着你。想从一开始就保留箭头，安装后选「Gecko Cursor 伴随模式」。退出时右击任务栏托盘里的守宫，选「退出并恢复系统鼠标」。

**Mac** 保留原来的指针，支持 Apple 芯片和 Intel。桌面版没有开发者签名，Mac 版也未经 Apple 公证。如果系统拦截，请用[网页版](https://yhlorra.github.io/Gecko-Cursor/)，无需关闭安全防护。

<details>
<summary>异常退出后，Windows 指针没有恢复怎么办？</summary>

先退出所有 Gecko Cursor 实例。安装版从开始菜单打开「恢复系统鼠标」。免安装版在下载文件所在文件夹打开 PowerShell，运行以下命令。

```powershell
.\GeckoCursor-Windows-Portable.exe --restore-cursor
```

</details>

<details>
<summary>怎么把手机上领到的守宫带到 Windows？</summary>

在程序旁新建 `adoption.txt`，只写领养码，例如 `5-1024`，保存后重新打开程序。编号只记录品系和花纹编号，不含昵称。网页版是 3D，桌面版是 2D，外观会有差别。

</details>

<details>
<summary>桌面版为什么需要输入权限？</summary>

桌面版根据鼠标和键盘活动做动作、响应快捷键。按键内容不会写入文件或上传。Mac 可能需要「辅助功能」和「输入监控」权限。只想在网页里玩，无需授予桌面权限。

</details>

[桌面操作与自定义精灵图](gecko-cursor/README.md) · [版本记录与文件校验](https://github.com/YHlorra/Gecko-Cursor/releases) · [第三方许可](THIRD_PARTY_NOTICES.txt)

<details>
<summary>本地开发和测试</summary>

网页使用 Node.js 22.20+ 和 Bun 1.5.0。在仓库根目录运行以下命令。

```sh
bun install --frozen-lockfile
bun run lint
bun run test
bun run build:all
bun run dev
```

网页输出到 `dist/`。离线网页与小工具包输出到 `artifacts/`。浏览器回归需要 Python、Playwright 和 Chromium，运行 `python scripts/browser_check.py`。桌面版在 `gecko-cursor/` 中使用 Rust 构建，见[开发说明](gecko-cursor/README.md#开发)。

</details>
