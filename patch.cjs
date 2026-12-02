const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const root = path.join(process.env.LOCALAPPDATA, 'Programs/antigravity/resources');
const archive = path.join(root, 'app.asar');
const backup = path.join(root, 'app.asar.before-zh-cn-2.37.0');
if (require('child_process').execFileSync('tasklist', ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'], {encoding:'utf8'}).toLowerCase().includes('antigravity.exe')) throw new Error('Please close Antigravity before applying or restoring the patch');
const liveArchive = fs.readFileSync(archive);
const liveHeader = JSON.parse(liveArchive.subarray(16, 16 + liveArchive.readUInt32LE(12)));
const livePackage = liveHeader.files['package.json'];
const liveBase = 8 + liveArchive.readUInt32LE(4);
const liveVersion = JSON.parse(liveArchive.subarray(liveBase + Number(livePackage.offset), liveBase + Number(livePackage.offset) + livePackage.size).toString()).version;
if (liveVersion !== '2.37.0') throw new Error(`Unsupported installed version: ${liveVersion}; expected 2.37.0`);
if (process.argv.includes('--restore')) {
  if (!fs.existsSync(backup)) throw new Error('Original backup is missing');
  fs.copyFileSync(backup, archive);
  console.log('Restored original app.asar');
  process.exit(0);
}
const buffer = fs.readFileSync(fs.existsSync(backup) ? backup : archive);
const header = JSON.parse(buffer.subarray(16, 16 + buffer.readUInt32LE(12)));
const dataStart = 8 + buffer.readUInt32LE(4);
const packageEntry = header.files['package.json'];
const installedVersion = JSON.parse(buffer.subarray(dataStart + Number(packageEntry.offset), dataStart + Number(packageEntry.offset) + packageEntry.size).toString()).version;
if (installedVersion !== '2.37.0') throw new Error(`Unsupported Antigravity version: ${installedVersion}; expected 2.37.0`);
const entries = [];
function collect(directory, prefix = '') {
  for (const [name, entry] of Object.entries(directory.files || {})) {
    const filename = prefix ? `${prefix}/${name}` : name;
    if (entry.files) collect(entry, filename);
    else if (!entry.unpacked && !entry.link) entries.push({filename, entry});
  }
}
collect(header);
const translations = JSON.parse(fs.readFileSync(path.join(__dirname, 'translations.json'), 'utf8'));
function translateDocument(dictionary) {
  if (window.__antigravityZhCn) return;
  window.__antigravityZhCn = true;
  document.documentElement.lang = 'zh-CN';
  const blocked = 'script,style,pre,code,textarea,[contenteditable="true"],[role="textbox"],.monaco-editor,.xterm,[data-message-author-role],[data-role="user"],[data-role="assistant"]';
  const translate = text => {
    const key = text.trim();
    return Object.hasOwn(dictionary, key) ? text.replace(key, dictionary[key]) : text;
  };
  function visit(root) {
    if (!root || root.nodeType !== Node.ELEMENT_NODE || root.closest(blocked)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement || node.parentElement.closest(blocked)) continue;
      const next = translate(node.nodeValue);
      if (next !== node.nodeValue) node.nodeValue = next;
    }
    for (const element of [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')]) {
      if (element.closest(blocked)) continue;
      for (const name of ['placeholder', 'title', 'aria-label']) {
        const current = element.getAttribute(name);
        if (current) {
          const next = translate(current);
          if (next !== current) element.setAttribute(name, next);
        }
      }
    }
  }
  visit(document.body);
  const pending = new Set();
  let scheduled = false;
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') pending.add(record.target.parentElement);
      else if (record.type === 'attributes') pending.add(record.target);
      else for (const node of record.addedNodes) pending.add(node.nodeType === 1 ? node : node.parentElement);
    }
    if (!scheduled && pending.size) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const roots = [...pending];
        pending.clear();
        roots.forEach(visit);
      });
    }
  }).observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['placeholder','title','aria-label']});
}
const renderer = `(${translateDocument.toString()})(${JSON.stringify(translations)})`;
new vm.Script(renderer);
const hook = `\n// Local Simplified Chinese UI patch, reversible via backup.\nconst zhCnElectron = require('electron');\nzhCnElectron.app.commandLine.appendSwitch('lang', 'zh-CN');\nzhCnElectron.app.on('web-contents-created', (_event, contents) => {\n  contents.on('dom-ready', () => {\n    try {\n      const url = new URL(contents.getURL());\n      if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) return;\n      const port = require('./languageServer').getLsPort();\n      if (Number(url.port) !== Number(port)) return;\n      void contents.executeJavaScript(${JSON.stringify(renderer)}).catch(error => console.warn('[zh-CN]', error.message));\n    } catch {}\n  });\n});\n`;
let offset = 0;
const chunks = [];
for (const {filename, entry} of entries) {
  let content = buffer.subarray(dataStart + Number(entry.offset), dataStart + Number(entry.offset) + entry.size);
  if (filename === 'dist/main.js') {
    content = Buffer.concat([content, Buffer.from(hook)]);
    new vm.Script(content.toString());
    const blockSize = entry.integrity?.blockSize || 4194304;
    const hash = data => crypto.createHash('sha256').update(data).digest('hex');
    const blocks = [];
    for (let i = 0; i < content.length; i += blockSize) blocks.push(hash(content.subarray(i, i + blockSize)));
    entry.integrity = {algorithm:'SHA256', hash:hash(content), blockSize, blocks};
  }
  entry.offset = String(offset);
  entry.size = content.length;
  offset += content.length;
  chunks.push(content);
}
const json = Buffer.from(JSON.stringify(header));
const payloadSize = Math.ceil((4 + json.length) / 4) * 4;
const prefix = Buffer.alloc(16);
prefix.writeUInt32LE(4, 0);
prefix.writeUInt32LE(payloadSize + 4, 4);
prefix.writeUInt32LE(payloadSize, 8);
prefix.writeUInt32LE(json.length, 12);
const result = Buffer.concat([prefix, json, Buffer.alloc(payloadSize - 4 - json.length), ...chunks]);
const resultHeader = JSON.parse(result.subarray(16,16+result.readUInt32LE(12)));
const resultBase = 8 + result.readUInt32LE(4);
for (const {filename,entry} of entries) {
  let check = resultHeader;
  for (const part of filename.split('/')) check = check.files[part];
  if (result.subarray(resultBase+Number(check.offset),resultBase+Number(check.offset)+check.size).length !== entry.size) throw new Error('Archive validation failed');
}
if (!fs.existsSync(backup)) fs.copyFileSync(archive, backup, fs.constants.COPYFILE_EXCL);
fs.writeFileSync(archive, result);
console.log(`Applied ${Object.keys(translations).length} translations; backup: ${backup}`);
