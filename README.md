# Antigravity 简体中文补丁

适用于 **Windows 桌面版 Antigravity 2.37.0**，提供 360 条界面短语的本地简体中文替换。非官方项目，与 Google 无隶属关系。

## 安装

需要 Node.js 18 或更新版本。下载本仓库并解压，**完全退出 Antigravity**，在仓库目录运行：

```powershell
node .\patch.cjs
```

重新打开 Antigravity。脚本默认定位 `%LOCALAPPDATA%\Programs\antigravity\resources\app.asar`，首次运行会在同目录保存 `app.asar.before-zh-cn-2.37.0` 原始备份。自定义安装路径暂不支持。

## 恢复英文

完全退出 Antigravity，再运行：

```powershell
node .\patch.cjs --restore
```

恢复依赖安装目录中的原始备份，请保留该文件。

## 原理和范围

脚本修改本机 Electron ASAR 包，在应用本地服务页面加载后对匹配的界面短语进行替换，同时设置 Chromium 语言为简体中文。词库覆盖登录、导航、任务、项目、设置、模型选择等常用短语；实际覆盖率取决于应用页面文本。

仅对应用自己的本地服务端口注入，排除代码、终端、输入区及部分聊天内容容器。不发送文案或账户数据到外部服务。精确短语替换仍可能碰到页面上与界面文案相同的普通文本。

## 验证状态与限制

- 已完成脚本语法检查、词库 JSON 解析及 ASAR 打包结构检查，并在本机写入补丁。
- **尚未完成重启后的视觉检查和登录后功能验证。** 词库条目数不代表所有页面均已完成翻译。
- 应用升级可能覆盖补丁。当前脚本只支持 2.37.0，请勿将旧版备份恢复到新版安装目录。
- 本仓库只提供原创补丁代码和词库，不包含 Antigravity 程序、原始 ASAR、账户数据或第三方资源。

## 文件

- `patch.cjs`：安装与恢复脚本，无第三方 npm 依赖。
- `translations.json`：英文短语到简体中文的映射，可按需补充。

代码与词库使用 MIT 许可证；Antigravity 商标及程序权利属于其各自权利人。
