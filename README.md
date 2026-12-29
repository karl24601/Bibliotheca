# Bibliotheca

Bibliotheca 是一款面向人文社科研究的桌面文献管理软件。你可以把同一本书的原著、译本和不同版次放在一起，分别记录译者、出版社和年份，再关联电脑里的 PDF。书目和笔记保存在本机，离线也能查阅和整理。

- 按作者、丛书、标签或知识领域查找文献，用知识导图查看分类和文献之间的关系。
- 批量导入书目，导出 CSV、RIS 或 Markdown，也可以把选中的文献发送到 Zotero。
- 在线检索图书、订阅 RSS，或用 MinerU 识别扫描版 PDF。需要时也可以接入 AI 服务或 [MCP 客户端](MCP.md)。

## 下载与安装

| 系统 | 下载 | 安装 |
| --- | --- | --- |
| Windows 10 / 11 x64 | [Windows 便携版](https://github.com/karl24601/Bibliotheca/releases/download/v1.0.0/Bibliotheca-1.0.0-Windows-x64.zip) | 把整个 ZIP 解压到有写入权限的目录，打开 `Bibliotheca.exe`。 |
| macOS 13 及以上，Apple Silicon | [Mac 版](https://github.com/karl24601/Bibliotheca/releases/download/v1.0.0/Bibliotheca-1.0.0-macOS-arm64.zip) | 解压后将 `Bibliotheca.app` 拖入“应用程序”。[查看 Mac 使用说明](MAC.md) |

Mac 也可以通过 [Homebrew](https://github.com/karl24601/homebrew-tap) 安装。

```sh
brew tap karl24601/tap
brew install --cask karl24601/tap/bibliotheca
```

[发布页](https://github.com/karl24601/Bibliotheca/releases/tag/v1.0.0)列出了每个安装包的 SHA-256。Windows 版未签名，Mac 版只有本地签名，未经 Apple 公证。两个版本都尚未在对应系统上完成实机验证。若系统拦截或验签失败，请暂停安装。

## 书库、备份与更新

初次使用可以先打开示例文献库。要整理自己的书目，在“工作台设置”中新建文献库，再从“录入文献”中选择“批量导入”。

在首页的“文献库备份”中，可以导出或恢复 JSON 备份，也可以设置本地自动备份或 WebDAV 备份。JSON 包含书目、分类、备注和文献关联，以明文保存。**本地图书文件、OCR 结果和 API 密钥不在 JSON 备份中。**

更新前先退出程序，备份数据目录和另外存放的书库、附件。

- **Windows** 数据保存在 `Bibliotheca.exe` 旁的 `Data` 文件夹。把新版解压到新目录，复制原来的整个 `Data` 文件夹，再启动新版。
- **Mac** 数据位于 `~/Library/Application Support/Bibliotheca/Data`。手动安装的用户可直接替换应用。通过 Homebrew 安装的用户可运行 `brew update`，再运行 `brew upgrade --cask karl24601/tap/bibliotheca`。本次图标更新版本号不变，已安装的用户可运行 `brew reinstall --cask karl24601/tap/bibliotheca`。

## API 配置

三个接口均可在“工作台设置 → API 管理”中配置，按需启用，不影响基础文献管理功能。

- **Zotero API**：登录 [Zotero API 密钥管理](https://www.zotero.org/settings/keys)，创建密钥，授予个人文献库的读取和写入权限。将密钥填入“Zotero API”并保存；导出文献时选择“直连 Zotero → 发送到 Zotero”。无需另填用户 ID。
- **MinerU API**：登录 [MinerU 官网](https://mineru.net/)，在 API 管理中申请精准解析 API Token（[接口文档](https://mineru.net/doc/docs/)）。在“MinerU API”中填入密钥，可同时记录名称与到期日期；在本地书库选择 PDF 的“MinerU OCR”，选择密钥及页码范围后提交识别。
- **MinerU 本地解析**　参照 [MinerU 官方指引](https://opendatalab.github.io/MinerU/zh/usage/cli_tools/) 安装 MinerU 4.x 和 Basic 模型，必要时在“本地书库 → 设置 → OCR 设置”中选择 `mineru-kit`。
- **AI API（以 DeepSeek 为例）**：登录 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 创建 API Key。在“AI API”中新增接口，完整地址填写 `https://api.deepseek.com/chat/completions`，模型名称例如 `deepseek-flash`（参见 [官方模型列表](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)），填写 API 密钥并保存。在文献研究或作者研究中选择该接口即可使用。

使用外部服务时，相应书目、PDF 或研究内容会发送给服务商；用量与费用以各服务平台为准。换电脑后可能需要重新填写密钥。

## 从源码构建

安装 Node.js 24 和 npm，在项目根目录运行以下命令。

```sh
npm ci
npm run build
npm test
```

**Windows** 在 PowerShell 中运行 `.\build-win.ps1`。脚本会下载并校验 Electron，构建结果位于 `build/Bibliotheca-1.0.0`。

**Mac** 另需 Python 3.9 或以上、rcodesign 0.29.0、zip 和 unzip。下载 [Electron 45.8.2 ARM64](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-darwin-arm64.zip)，把压缩包放在项目根目录，确保 `build/mac` 和目标 ZIP 尚不存在，再运行以下命令。

```sh
python3 build-mac.py electron-v45.8.2-darwin-arm64.zip
```

构建脚本将 `src/macOS.icns` 原样放入应用，使用本地签名，统一文件、目录和符号链接的修改时间。打包前和解压后均检查应用与图标，在 Mac 上还会调用系统的 `iconutil` 和 `codesign` 进行验证。通过检查后才生成 `build/Bibliotheca-1.0.0-macOS-arm64.zip`。

仅在需要改动图案时，在 Mac 上运行以下命令重绘。脚本使用系统自带的 `iconutil` 编译 10 个规格，反向解包核对尺寸后才替换图标。常规打包无需安装绘图依赖。

```sh
npm install --no-save --package-lock=false @resvg/resvg-js@2.6.2
node make-mac-icon.mjs
```

## 许可

项目代码采用 [MIT 许可证](LICENSE)。第三方组件和素材保留各自的权利。再分发时请保留[第三方许可声明](third-party-notices.txt)及安装包中的 Electron 和 Chromium 许可文件。
