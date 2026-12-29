# Gecko Cursor

![Gecko Cursor](brand/tray.png) 一只跟着鼠标走的豹纹守宫。[打开网页版](https://yhlorra.github.io/Gecko-Cursor/) · [下载桌面版](https://github.com/YHlorra/Gecko-Cursor/releases/latest)

## Windows

下载[免安装版](https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-Windows-Portable.exe)或[安装版](https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/GeckoCursor-Windows-Setup.exe)。升级前，右击旧版的托盘图标，点「退出并恢复系统鼠标」。

右击托盘里的守宫，最上面两项就是鼠标开关。打勾的是当前模式，快捷键为 `Ctrl + Shift + G`。

- **跟随模式（保留箭头）** 保持原来的系统指针，守宫跟着走。
- **守宫光标（替换箭头）** 守宫鼻尖对准点击位置。程序只在成功显示 3D 画面后才尝试将 Windows 的常用指针换成小圆点。如果替换失败，会切回跟随模式。

普通启动默认使用守宫光标。切换只对本次运行生效。想从启动就保留系统箭头，请从开始菜单选「Gecko Cursor 伴随模式」，用 `--follow` 启动，或在程序旁放一个空的 `follow.txt`。

- 托盘菜单可以换品系、尺寸、描边、隐藏或退出。隐藏和正常退出时会尝试还原系统指针。强制结束进程不执行清理。若鼠标没有还原，先退出其他实例，再从开始菜单选「恢复系统鼠标」或运行程序并加上 `--restore-cursor`。
- 程序监听鼠标和按键活动以驱动动作与快捷键。动作队列仅保留短时移动、点击、滚轮及敲击类型，不把输入内容写入文件或上传。
- 想见到网页上领养的同一只守宫，把领养码单独写进程序旁的 `adoption.txt`，例如 `5-1024`，再重新启动。也可使用 `--adopt 5-1024`。编号记录品系和花纹，不含昵称。

## 3D 显示

从 v0.3.0 起，桌面与网页共用同一套 3D 模型、动作和花纹算法。右击托盘图标可以选「摸摸」「翻肚皮」「哄睡」和「选择品系」。

桌面需要支持 OpenGL 3.2 的显卡驱动。3D 加载完成前窗口保持透明。如果一直没有出现，查看托盘提示，点「显示守宫」重试，也可以打开[网页版](https://yhlorra.github.io/Gecko-Cursor/)。无法显示 3D 时保留原鼠标。

## macOS

两种模式都保留原生指针。可以选「跟随模式」或「守宫鼻尖对准指针」。输入监听可能需要辅助功能与输入监控权限。若系统阻止打开，请用网页版。不要关闭系统安全保护。

## 动作

| 操作 | 反应 |
| --- | --- |
| 移动、悬停、拖动、等待 | 爬行、抬爪、拔河、追尾 |
| 打字 | 前爪交替拍打，连续打字时淡出 |
| 左键、右键、中键、滚轮 | 拍爪或舔鼻、歪头、趴低抖尾、爬行 |
| 轻晃、猛甩、静止 6.5 秒 | 冒爱心、翻肚皮、休眠 |

## 开发

从完整仓库构建，需要 Bun 1.5.0 和 Rust。在本目录执行 `cargo test --locked` 和 `cargo build --release --locked`。Bun 只在构建时使用。桌面通过 QuickJS 运行打包到程序里的共享 TypeScript 逻辑，通过 OpenGL 执行与 WebGL 相同的着色器。系统窗口、托盘和输入由 Rust 处理。桌面许可证见 [Cargo.toml](Cargo.toml)。

交互和贴纸设计参考了 [Cat Cursor](https://catcursor.org/)。
