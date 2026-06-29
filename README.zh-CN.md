# GitHub 中文化浏览器插件

这是从油猴脚本移植的 Manifest V3 浏览器插件版本，用本地词库将 GitHub 主站界面的常用菜单、标题、按钮和提示翻译成中文。

## 特性

- 仅在 `https://github.com/*` 上运行。
- 本地加载 `locals.js` 词库，不依赖远程脚本注入。
- 支持 GitHub Turbo 页面切换后的动态翻译。
- 支持 React GlobalNav 头部和弹层菜单翻译。
- 提供扩展弹窗开关：正则翻译、描述翻译、未命中词条记录。
- 仓库简介可通过后台脚本请求远程翻译接口。

## 安装

1. 打开 Chrome 或 Edge 的扩展管理页。
2. 开启“开发者模式”。
3. 选择“加载已解压的扩展程序”。
4. 选择本项目目录。

## 权限说明

- `storage`：保存扩展开关和未命中词条。
- `https://github.com/*`：注入内容脚本并翻译 GitHub 主站页面。
- `https://fanyi.iflyrec.com/*`：用于仓库简介的远程翻译请求。

## 文件说明

- `manifest.json`：扩展清单，只匹配 GitHub 主站。
- `locals.js`：本地词库文件，来自 `maboloshi/github-chinese`。
- `content.js`：页面翻译逻辑。
- `background.js`：远程简介翻译请求代理。
- `popup.html` / `popup.css` / `popup.js`：扩展开关和未命中词条导出。

## 和油猴版的差异

- 去掉 `gist.github.com`、`skills.github.com`、`education.github.com`、`www.githubstatus.com`，只翻译 `github.com`。
- 使用 `chrome.storage.local` 替代 `GM_getValue` / `GM_setValue`。
- 使用扩展后台脚本替代 `GM_xmlhttpRequest`。
- 使用扩展弹窗替代油猴菜单。

## 来源与许可

原油猴脚本和词库来自 [maboloshi/github-chinese](https://github.com/maboloshi/github-chinese)。本项目作为浏览器扩展移植版，沿用 GPL-3.0 许可。

