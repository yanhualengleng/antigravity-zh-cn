'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {execFileSync} = require('child_process');
const {openArchive, hash} = require('./asar.cjs');
const begin = '// BEGIN ANTIGRAVITY ZH-CN V2';
const end = '// END ANTIGRAVITY ZH-CN V2';
function readJson(filename) { return JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '')); }
function atomicWrite(filename, content) {
  const temporary = filename + '.zh-cn-tmp-' + process.pid;
  try {
    fs.writeFileSync(temporary, content, {flag:'wx'});
    fs.renameSync(temporary, filename);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function stripPatch(source) {
  const start = source.indexOf(begin);
  if (start !== -1) {
    const finish = source.indexOf(end, start);
    if (finish === -1 || source.indexOf(begin, start + begin.length) !== -1) throw new Error('汉化标记异常，停止修改');
    source = source.slice(0, start) + source.slice(finish + end.length).replace(/^\r?\n/, '');
  }
  const legacy = '\n// Local Simplified Chinese UI patch, reversible via backup.\n';
  const legacyStart = source.indexOf(legacy);
  if (legacyStart !== -1) {
    const tail = source.slice(legacyStart);
    // Recognize the exact structure of this project's earlier appended hook.
    const expected = /^\n\/\/ Local Simplified Chinese UI patch, reversible via backup\.\nconst zhCnElectron = require\('electron'\);\nzhCnElectron\.app\.commandLine\.appendSwitch\('lang', 'zh-CN'\);\nzhCnElectron\.app\.on\('web-contents-created', \(_event, contents\) => \{\n  contents\.on\('dom-ready', \(\) => \{\n    try \{\n      const url = new URL\(contents\.getURL\(\)\);\n      if \(!\['127\.0\.0\.1','localhost','\[::1\]'\]\.includes\(url\.hostname\)\) return;\n      const port = require\('\.\/languageServer'\)\.getLsPort\(\);\n      if \(Number\(url\.port\) !== Number\(port\)\) return;\n      void contents\.executeJavaScript\("(?:[^"\\]|\\.)*"\)\.catch\(error => console\.warn\('\[zh-CN\]', error\.message\)\);\n    \} catch \{\}\n  \}\);\n\}\);\n*$/;
    if (!expected.test(tail)) throw new Error('旧汉化补丁结构不匹配，停止以保护其他修改');
    source = source.slice(0, legacyStart);
  }
  return source;
}
function inspect(buffer) {
  const archive = openArchive(buffer);
  const pkg = JSON.parse(archive.read('package.json'));
  const main = path.posix.normalize((pkg.main || '').replaceAll('\\', '/')).replace(/^\.\//, '');
  if (!main || main.startsWith('../') || main.startsWith('/') || !/\.(?:c?js)$/.test(main) || pkg.type === 'module') throw new Error('暂不支持此版本的入口格式');
  const lsModule = path.posix.join(path.posix.dirname(main), 'languageServer.js');
  const lsCode = archive.read(lsModule).toString('utf8');
  if (!/(?:exports\.getLsPort\s*=|function getLsPort\s*\()/.test(lsCode)) throw new Error('语言服务端口接口已变化，需要更新适配');
  const source = archive.read(main).toString('utf8');
  new vm.Script(source);
  stripPatch(source);
  return {archive, version:String(pkg.version || 'unknown'), main, lsModule, source};
}
function dictionaryAt(directory) {
  const dictionary = readJson(path.join(directory, 'translations.json'));
  const userFile = path.join(directory, 'translations.user.json');
  const user = fs.existsSync(userFile) ? readJson(userFile) : {};
  for (const [label, values] of [['内置词典', dictionary], ['用户词典', user]]) {
    if (!values || Array.isArray(values) || typeof values !== 'object') throw new Error(label + '必须是 JSON 对象');
    for (const [key,value] of Object.entries(values)) {
      if (!key.trim() || typeof value !== 'string' || key.length > 2000 || value.length > 4000) throw new Error(label + '包含无效条目');
    }
  }
  return Object.fromEntries([...Object.entries(dictionary), ...Object.entries(user).filter(([,value]) => value.trim())].filter(([,value]) => value.trim()));
}
function assertClosed(resources) {
  if (process.platform !== 'win32') return;
  const executable = 'Antigravity.exe';
  const listing = execFileSync('tasklist', ['/FI', 'IMAGENAME eq ' + executable, '/NH'], {encoding:'utf8', windowsHide:true});
  if (listing.toLowerCase().includes(executable.toLowerCase())) throw new Error('请先关闭所有 Antigravity 窗口，再运行一键汉化；脚本不会强制结束进程');
}
function extract(info, dictionary, stateDir, output) {
  fs.mkdirSync(output, {recursive:true});
  const missing = {};
  const observedFile = path.join(stateDir, 'missing-translations.json');
  if (fs.existsSync(observedFile)) {
    for (const [key] of Object.entries(readJson(observedFile))) if (!dictionary[key]) missing[key] = '';
  }
  const candidates = {};
  // These are review candidates, not an assertion that every source string is UI text.
  for (const [filename, entry] of info.archive.entries) {
    if (!/\.(?:js|json|html)$/.test(filename) || /(?:^|\/)node_modules\//.test(filename) || entry.unpacked || entry.link || entry.size > 4 * 1024 * 1024) continue;
    const source = info.archive.read(filename).toString('utf8');
    const pattern = /(["'`])((?:(?!\1)[^\\\r\n]|\\.){3,300})\1/g;
    let match;
    while ((match = pattern.exec(source)) && Object.keys(candidates).length < 3000) {
      const text = match[2].trim();
      if (dictionary[text] || !/^[A-Z][A-Za-z0-9 ,.!?:;()’'\-]{2,}$/.test(text) || !/\s/.test(text) || /(?:https?|Bearer|[A-Za-z0-9_-]{32,})/.test(text)) continue;
      candidates[text] = '';
    }
  }
  atomicWrite(path.join(output, 'missing-translations.json'), JSON.stringify(missing, null, 2) + '\n');
  atomicWrite(path.join(output, 'candidate-translations.json'), JSON.stringify(candidates, null, 2) + '\n');
  console.log(`已导出 ${Object.keys(missing).length} 条实际界面漏译及 ${Object.keys(candidates).length} 条待人工筛选的源码候选：${output}`);
  console.log('将需要的词条合并到 translations.user.json，填写中文后重新运行 apply。未打开过的界面须先浏览，才能收集实际漏译。');
}
function main(argv = process.argv.slice(2)) {
  let command = 'apply';
  let resources = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity', 'resources');
  let output = path.join(__dirname, 'output');
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (['apply','restore','extract','check'].includes(arg)) command = arg;
    else if (arg === '--restore') command = 'restore';
    else if (arg === '--resources' || arg === '--output') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(arg + '缺少路径');
      if (arg === '--resources') resources = path.resolve(argv[++i]); else output = path.resolve(argv[++i]);
    } else throw new Error('未知参数: ' + arg);
  }
  resources = path.resolve(resources);
  const filename = path.join(resources, 'app.asar');
  const buffer = fs.readFileSync(filename);
  const info = inspect(buffer);
  const stateDir = path.join(resources, 'app.asar.zh-cn');
  const manifestFile = path.join(stateDir, 'manifest.json');
  const dictionary = dictionaryAt(__dirname);
  console.log(`Antigravity ${info.version}；入口 ${info.main}；词条 ${Object.keys(dictionary).length}；结构检查通过`);
  if (command === 'check') {
    console.log(fs.existsSync(manifestFile) && info.source.includes(begin) ? '当前已安装汉化，可重新 apply 更新词典。' : '可安装；未知未来版本仍须结构检查，不能承诺永久兼容。');
    return;
  }
  if (command === 'extract') { extract(info, dictionary, stateDir, output); return; }
  assertClosed(resources);
  fs.mkdirSync(stateDir, {recursive:true});
  const manifest = fs.existsSync(manifestFile) ? readJson(manifestFile) : null;
  const currentHash = hash(buffer);
  if (command === 'restore') {
    if (!manifest || manifest.version !== info.version || manifest.patchedSha256 !== currentHash) throw new Error('当前版本或哈希与安装记录不同，拒绝覆盖后续更新/其他补丁');
    const backup = path.resolve(stateDir, manifest.backup);
    const backupRoot = path.resolve(stateDir, 'backups') + path.sep;
    if (!backup.startsWith(backupRoot)) throw new Error('备份路径异常');
    const original = fs.readFileSync(backup);
    if (hash(original) !== manifest.originalSha256) throw new Error('备份哈希不一致');
    atomicWrite(filename, original);
    console.log('已恢复本轮汉化前的归档；原有其他补丁与备份保留。');
    return;
  }
  const marker = `\n${begin}\nrequire(require('path').join(process.resourcesPath, 'app.asar.zh-cn', 'runtime.cjs'));\n${end}\n`;
  const mainCode = stripPatch(info.source).trimEnd() + '\n' + marker;
  new vm.Script(mainCode);
  const result = info.archive.replace(new Map([[info.main, Buffer.from(mainCode)]]));
  const backupName = path.join('backups', info.version.replace(/[^a-zA-Z0-9._-]/g, '_') + '-' + currentHash + '.asar');
  const backup = path.join(stateDir, backupName);
  fs.mkdirSync(path.dirname(backup), {recursive:true});
  if (!fs.existsSync(backup)) fs.copyFileSync(filename, backup, fs.constants.COPYFILE_EXCL);
  if (hash(fs.readFileSync(backup)) !== currentHash) throw new Error('备份校验失败');
  // Preserve the original restore point on dictionary-only reapplications.
  const sameInstall = manifest && manifest.version === info.version && manifest.patchedSha256 === currentHash && info.source.includes(begin);
  for (const file of ['renderer.cjs', 'runtime.cjs']) {
    const content = fs.readFileSync(path.join(__dirname, file));
    new vm.Script(content.toString('utf8'));
    atomicWrite(path.join(stateDir, file), content);
  }
  atomicWrite(path.join(stateDir, 'translations.json'), JSON.stringify(dictionary, null, 2));
  atomicWrite(path.join(stateDir, 'config.json'), JSON.stringify({version:info.version, languageServerModule:info.lsModule}, null, 2));
  const nextManifest = {version:info.version, main:info.main, backup:sameInstall ? manifest.backup : backupName, originalSha256:sameInstall ? manifest.originalSha256 : currentHash, patchedSha256:hash(result), dictionarySha256:hash(Buffer.from(JSON.stringify(dictionary)))};
  atomicWrite(filename, result);
  atomicWrite(manifestFile, JSON.stringify(nextManifest, null, 2) + '\n');
  extract(info, dictionary, stateDir, output);
  console.log('汉化已安装。重新启动 Antigravity 后生效；实际未翻译文案会持续写入 ' + path.join(stateDir, 'missing-translations.json'));
}
if (require.main === module) {
  try { main(); } catch (error) { console.error('汉化失败：' + error.message); process.exitCode = 1; }
}
module.exports = {main, inspect, stripPatch, dictionaryAt};
