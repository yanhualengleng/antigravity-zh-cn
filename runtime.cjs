'use strict';
const fs = require('fs');
const path = require('path');
const {app, Menu, dialog} = require('electron');
const translateDocument = require('./renderer.cjs');
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const dictionary = JSON.parse(fs.readFileSync(path.join(__dirname, 'translations.json'), 'utf8'));
const renderer = '(' + translateDocument.toString() + ')(' + JSON.stringify(dictionary) + ')';
const missingFile = path.join(__dirname, 'missing-translations.json');
let missing = {};
try {
  const saved = JSON.parse(fs.readFileSync(missingFile, 'utf8'));
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) missing = saved;
} catch {}
for (const key of Object.keys(missing)) if (dictionary[key]) delete missing[key];
function persist() {
  const temporary = missingFile + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(Object.entries(missing).sort(([a],[b]) => a.localeCompare(b))), null, 2) + '\n');
  fs.renameSync(temporary, missingFile);
}
function trusted(contents) {
  if (contents.isDestroyed() || contents.getType() === 'webview') return false;
  const url = new URL(contents.getURL());
  const ls = require(path.join(app.getAppPath(), config.languageServerModule));
  return url.protocol === 'https:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname) && Number(url.port) === Number(ls.getLsPort());
}

let nativePersistTimer;
// Translate application-owned native labels while preserving callbacks and dialog results.
function nativeText(value) {
  if (typeof value !== 'string') return value;
  const plain = value.replace(/&(?=[A-Za-z])/g, '');
  const translated = dictionary[value] || dictionary[plain];
  if (translated) return translated;
  if (Object.keys(missing).length < 3000 && /^[A-Za-z][A-Za-z ,.!?:;()’'\-]{1,200}$/.test(plain) && !Object.hasOwn(missing, plain)) {
    missing[plain] = '';
    clearTimeout(nativePersistTimer);
    nativePersistTimer = setTimeout(() => {try {persist();} catch {}}, 200);
    nativePersistTimer.unref();
  }
  return value;
}
if (typeof Menu.buildFromTemplate === 'function') {
  const original = Menu.buildFromTemplate;
  function translateItems(items) {
    return items.map(item => {
      if (!item || typeof item !== 'object' || typeof item.click === 'undefined' && !Object.hasOwn(item, 'label') && !Object.hasOwn(item, 'role') && !Object.hasOwn(item, 'type')) return item;
      // Existing MenuItem instances carry internal state and must not be spread.
      if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) return item;
      const copy = {...item};
      for (const key of ['label', 'sublabel', 'toolTip']) if (copy[key]) copy[key] = nativeText(copy[key]);
      if (Array.isArray(copy.submenu)) copy.submenu = translateItems(copy.submenu);
      return copy;
    });
  }
  Menu.buildFromTemplate = function(template) { return original.call(this, translateItems(template)); };
}
for (const name of ['showMessageBox','showMessageBoxSync','showOpenDialog','showOpenDialogSync','showSaveDialog','showSaveDialogSync']) {
  const original = dialog[name];
  if (typeof original !== 'function') continue;
  dialog[name] = function(...args) {
    const index = args.length - 1;
    const options = args[index];
    if (options && typeof options === 'object') {
      const copy = {...options};
      for (const key of ['title','message','detail','buttonLabel','checkboxLabel']) if (copy[key]) copy[key] = nativeText(copy[key]);
      if (Array.isArray(copy.buttons)) copy.buttons = copy.buttons.map(nativeText);
      args[index] = copy;
    }
    return original.apply(this, args);
  };
}

app.commandLine.appendSwitch('lang', 'zh-CN');
app.on('web-contents-created', (_event, contents) => {
  let timer;
  let collecting = false;
  async function collect() {
    if (collecting) return;
    collecting = true;
    try {
      if (!trusted(contents)) return;
      const values = await contents.executeJavaScript('window.__antigravityZhCnTakeMissing ? window.__antigravityZhCnTakeMissing() : []');
      let changed = false;
      if (Array.isArray(values)) for (const value of values) {
        if (Object.keys(missing).length >= 3000) break;
        if (typeof value !== 'string' || value.length > 400 || dictionary[value] || Object.hasOwn(missing, value)) continue;
        missing[value] = '';
        changed = true;
      }
      if (changed) persist();
    } catch (error) {
      console.warn('[zh-CN] 未翻译词条收集失败:', error.message);
    } finally { collecting = false; }
  }
  contents.on('dom-ready', async () => {
    clearInterval(timer);
    try {
      if (!trusted(contents)) return;
      await contents.executeJavaScript(renderer);
      await collect();
      timer = setInterval(collect, 2500);
      timer.unref();
    } catch (error) { console.warn('[zh-CN] 界面翻译失败:', error.message); }
  });
  contents.once('destroyed', () => clearInterval(timer));
});
try { persist(); } catch (error) { console.warn('[zh-CN] 无法写入待翻译文件:', error.message); }
