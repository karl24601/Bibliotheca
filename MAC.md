# 在 Mac 上使用 Bibliotheca

适用于搭载 Apple 芯片、运行 macOS 13 或更高版本的 Mac。解压后，将 `Bibliotheca.app` 拖入“应用程序”。

首次打开前，可在终端检查应用签名。

```sh
codesign --verify --deep --strict --verbose=2 /Applications/Bibliotheca.app
```

1.0.0 仅使用本地签名，未经 Apple 公证，尚未在 Mac 上完成验签和启动测试。即使文件完整，系统也可能阻止打开。若验签失败或系统拦截，请暂停安装。

关闭主窗口后，点 Dock 中的图标可以重新打开。按 ⌘Q 退出应用。要备份本机数据，请先退出程序，在 Finder 中按 ⇧⌘G，输入 `~/Library/Application Support/Bibliotheca/Data`，复制整个文件夹。存放在其他位置的书库和附件请另行备份。
