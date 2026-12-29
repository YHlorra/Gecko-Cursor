# Gecko Cursor

![Gecko Cursor](brand/tray.png) 一只跟着鼠标走的豹纹守宫。[打开网页版](https://yhlorra.github.io/Gecko-Cursor/) · [下载桌面版](https://github.com/YHlorra/Gecko-Cursor/releases/latest)

## Windows

在这个目录运行 `cargo build --release --locked`。本地生成的 `target/release/gecko-cursor.exe` 可以单独运行。对外分发的安装包以 [GitHub Releases](https://github.com/YHlorra/Gecko-Cursor/releases) 中实际列出的文件为准。

- 直接启动后，程序会在首次跟踪到位置且成功绘制后尝试用小圆点代替 Windows 的常用系统光标。按 `Ctrl + Shift + G` 切换伴随模式。需要保留系统箭头时，启动时加 `--follow`。
- 安装版在开始菜单提供「Gecko Cursor 伴随模式」和「恢复系统鼠标」。使用恢复入口前先退出正在运行的实例。
- 在托盘中可以换品系、尺寸、描边、显隐和精灵图，也可以退出。隐藏、退出和捕获到异常时会尝试重新加载系统光标方案。强制结束进程不执行清理。若鼠标没有还原，退出其他实例后，用相同程序加 `--restore-cursor` 重新加载当前系统指针方案。
- 程序监听鼠标和按键活动以驱动动作与快捷键。动作队列仅保留短时移动、点击、滚轮及敲击类型，不把输入内容写入文件或上传。
- 从领养证恢复品系和花纹编号时，在程序旁创建 `adoption.txt`，只写一行编号，例如 `1-7345`。也可使用 `--adopt 1-7345`。编号不含昵称。网页版 3D 和桌面 2D 使用不同的绘制方式。

## macOS

保留原生鼠标，使用透明窗口呈现守宫。输入监听可能需要辅助功能与输入监控权限。若系统阻止打开，请用网页版。不要关闭系统安全保护。

## 动作

| 操作 | 反应 |
| --- | --- |
| 移动、悬停、拖动、等待 | 爬行、抬爪、拔河、追尾 |
| 打字 | 前爪交替拍打，连续打字时淡出 |
| 左键、右键、中键、滚轮 | 拍爪或舔鼻、歪头、趴低抖尾、爬行 |
| 轻晃、猛甩、静止 6.5 秒 | 冒爱心、翻肚皮、休眠 |

## 自定义精灵图

把 `gecko_sheet.png` 和 `gecko_sheet.json` 放入可执行文件旁的 `sprites/`，清单示例见 [gecko_sheet.example.json](sprites/gecko_sheet.example.json)。程序优先使用有效的本地精灵图，可从托盘切回程序绘制。

## 开发

桌面采用 Rust、winit 和 tiny-skia。Windows 使用逐像素透明分层窗口，macOS 使用 Core Graphics。运行 `cargo test --locked` 验证行为和资源，桌面版许可证在 [Cargo.toml](Cargo.toml) 中声明为 MIT。
