# Antigravity 简体中文补丁

Windows 桌面版 Antigravity 的非官方本地简体中文界面补丁，与 Google 无隶属关系。**目前验证的应用版本为 2.37.0**；已进行脚本语法、词库 JSON、ASAR 打包结构检查和本机写入验证，尚未完成重启后的视觉检查及登录后功能验证。不承诺 100% 翻译，也不承诺未来版本始终受支持。

## 一键使用

下载并解压完整项目，双击 **`一键汉化.cmd`** 即直接执行 `apply` 安装汉化，**不显示菜单，也无需选择操作**。其他操作通过参数运行：

| 操作 | 用途 |
| --- | --- |
| `apply` | 安装或更新汉化；合并项目词库与自定义词库。 |
| `restore` | 校验安装状态后恢复当前版本对应的备份。 |
| `extract` | 导出运行时待翻译文案与静态候选。 |
| `check` | 检查安装、版本、结构与补丁状态。 |

启动器不会主动关闭 Antigravity、终止进程或修改地区、资格逻辑；需要关闭应用时由主程序提示，请自行保存工作并退出后重试。运行结束后窗口会显示结果并暂停，便于查看错误。

需要 **Node.js 18 或更新版本**，无需安装 npm 依赖。启动器依次寻找 PATH 中的 Node、已安装的 Codex 内置 Node、此前下载的便携 Node。均不可用时，从官方 `https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt` 读取 Windows x64 ZIP 文件名，下载同目录中的 `node-v22.<次版本>.<补丁版本>-win-x64.zip`，验证 SHA256 后解压至：

```text
%LOCALAPPDATA%\AntigravityZhCn\runtime\
```

自动下载需要联网，使用 Windows x64 包；不运行安装器、不修改系统 PATH、不要求管理员权限。下载或校验失败会停止。便携目录包含链接、解压路径越界或目标目录冲突时也会停止，避免覆盖其他文件。临时下载文件仅在本次创建的目录中清理。已有合适 Node 时无需下载。

## 命令行与自定义路径

主程序统一接口如下；省略操作默认为 `apply`：

```powershell
node .\patch.cjs apply
node .\patch.cjs restore
node .\patch.cjs extract
node .\patch.cjs check
node .\patch.cjs apply --resources 'D:\Apps\Antigravity\resources' --output 'D:\Reports\AntigravityZhCn'
```

`--resources <path>` 指向包含 `app.asar` 的 **resources 目录**，不是 ASAR 文件。默认安装位置为 `%LOCALAPPDATA%\Programs\antigravity\resources`。`--output <dir>` 指定报告/导出目录，默认是项目中的 `output/`。

启动器始终不显示菜单；无参数或仅提供路径参数时默认 `apply`。CMD 在结束时显示结果并暂停：

```powershell
.\一键汉化.cmd
.\一键汉化.cmd restore
.\一键汉化.cmd check
.\一键汉化.cmd apply --resources 'D:\Apps\Antigravity\resources'
.\一键汉化.cmd extract --output 'D:\Reports\AntigravityZhCn'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\launcher.ps1 check
```

需要无人值守时直接调用 `launcher.ps1` 或 `node patch.cjs`，两者都返回退出码；成功为 0，失败为非 0。启动器将工作目录设为项目目录，因此传入的相对路径相对于项目解析。`一键汉化.cmd` 使用兼容 Windows 的 ASCII 内容，含中文提示的 `launcher.ps1` 使用 UTF-8 BOM，兼容 Windows PowerShell 5.1。

## 新版本适配与恢复

新版主程序根据资源结构识别和定位补丁位置：未来版本若结构兼容，可自动适配；遇到未知或不兼容结构时停止，不强行修改。**2.37.0 以外的版本尚未经本项目验证**，结构兼容也不等于功能和翻译覆盖已验证。应用升级可能覆盖补丁，升级后应先运行 `check`。

备份存放在安装目录内：

```text
resources/app.asar.zh-cn/backups/<version>-<hash>.asar
```

备份保存应用补丁前的安装状态；如果当时已有其他补丁，它们应保留在备份中。`restore` 只选择**当前应用版本**对应的备份，并校验当前安装哈希及备份完整性，避免跨版本恢复或覆盖安装后新增的其他补丁。校验不一致时应停止，不通过强行恢复来抹掉其他修改。请保留备份，不要将旧版本备份手工覆盖到新版安装目录。

## 补充未翻译文案

新版补丁在运行时发现未知 UI 文案后，写入安装目录中的：

```text
resources/app.asar.zh-cn/missing-translations.json
```

文件以英文文案为键，待填写的中文值为空字符串，例如：

```json
{
  "Example interface label": ""
}
```

1. 使用应用，让需要补充的界面出现，再自行退出应用。
2. 将 `missing-translations.json` **复制**到项目目录并命名为 `translations.user.json`；若该文件已存在，请合并条目，保留已经填写的翻译。
3. 将空值填写为中文，保留英文键和合法 JSON 格式。
4. 重新运行 `apply`，再启动应用查看效果。

`translations.json` 是项目基础词库；`translations.user.json` 是个人补充词库，默认不提交到 Git。收集文件不会自动变成已生效翻译，必须填写后重新安装补丁。

## 导出与隐私

运行 `extract` 后，默认在项目 `output/` 中导出：

- `missing-translations.json`：运行时收集的待翻译条目，通常保留英文键和空中文值。
- `candidate-translations.json`：从应用静态资源中提取的候选文案，需要人工筛选，并不保证都是 UI 或都适合翻译。

报告/导出以界面文案、静态候选及补丁诊断信息为范围，不读取用户对话、代码或项目文件；但**运行时识别采用启发式规则，可能误报**，也可能将页面上与界面文案相同的普通文本当成候选。此范围说明不构成导出文件绝无敏感信息的保证。请在本地检查，**不要公开导出文件或直接上传完整报告**。默认 `output/` 已加入 Git 忽略，自定义导出目录请自行妥善保存。

补丁只在本机替换匹配的界面短语，不将文案或账户数据发送到外部翻译服务；启动器联网仅用于缺少 Node 时从官方站点下载运行时。主程序负责限定注入范围并排除代码、终端、输入区及聊天内容容器，实际效果仍需在目标应用中验证。

## 原生菜单与常见对话框

除应用页面中的匹配 UI 文案外，运行时补丁也支持应用通过 Electron 创建的原生菜单与常见对话框：

- **原生菜单**：翻译 `Menu.buildFromTemplate` 模板及其子菜单中的标签、副标签和工具提示；保留菜单动作与回调。
- **消息、打开和保存对话框**：支持 `showMessageBox`、`showOpenDialog`、`showSaveDialog` 及各自同步接口中的标题、消息、详情、按钮和复选框标签；保留对话框返回结果。

仅替换词库中匹配的应用文案；覆盖范围取决于应用使用的接口与词库内容。系统自行生成的文字、未匹配的短语和已经创建的菜单实例不保证会翻译，也不会因此改变地区判断或账户资格逻辑。

## 回归验证

engine 自带 `regression.cjs`，无需 npm 依赖，在项目目录运行：

```powershell
node .\regression.cjs
```

验证包含未来版本结构夹具、重复应用、恢复保护、其他已有补丁与 unpacked 文件保留、自定义词库覆盖、分段文本节点、后续文本更新，以及私人对话和代码文本排除。脚本使用临时夹具并在结束时清理，不向真实安装目录应用补丁。夹具通过不能替代真实未来版本或原生菜单、对话框的视觉与功能验证。

## 许可

沿用仓库原有 **MIT 许可证**，详见 `LICENSE`。本仓库提供补丁代码和词库，不分发 Antigravity 程序、原始 ASAR、用户账户数据或第三方资源；商标及程序权利属于各自权利人。
