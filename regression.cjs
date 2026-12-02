'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const {spawnSync} = require('child_process');
const {openArchive} = require('./asar.cjs');
const {dictionaryAt} = require('./patch.cjs');
const translateDocument = require('./renderer.cjs');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'antigravity-zh-regression-'));
function archiveFixture(files) {
  const header = {files:{}};
  const chunks = [];
  let offset = 0;
  for (const [filename, text] of Object.entries(files)) {
    const parts = filename.split('/');
    const name = parts.pop();
    let parent = header;
    for (const part of parts) parent = parent.files[part] ||= {files:{}};
    const bytes = Buffer.from(text);
    parent.files[name] = {offset:String(offset), size:bytes.length};
    offset += bytes.length;
    chunks.push(bytes);
  }
  header.files['native.node'] = {unpacked:true, size:12};
  const json = Buffer.from(JSON.stringify(header));
  const payloadSize = Math.ceil((4 + json.length) / 4) * 4;
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4,0);
  prefix.writeUInt32LE(payloadSize + 4,4);
  prefix.writeUInt32LE(payloadSize,8);
  prefix.writeUInt32LE(json.length,12);
  return Buffer.concat([prefix,json,Buffer.alloc(payloadSize - 4 - json.length),...chunks]);
}
function run(command, resources, success = true) {
  const result = spawnSync(process.execPath, [path.join(__dirname,'patch.cjs'),command,'--resources',resources,'--output',path.join(directory,'output')], {encoding:'utf8'});
  assert.equal(result.status === 0, success, result.stdout + result.stderr);
  return result;
}
try {
  const resources = path.join(directory, 'resources');
  fs.mkdirSync(resources);
  const initial = archiveFixture({'package.json':JSON.stringify({version:'99.12.0',main:'dist/main.js'}),'dist/main.js':'"use strict";\n// unrelated patch must survive\n','dist/languageServer.js':'exports.getLsPort = () => 12345;','dist/preload.js':'// existing region patch'});
  const filename = path.join(resources, 'app.asar');
  fs.writeFileSync(filename, initial);
  run('apply', resources);
  const once = fs.readFileSync(filename);
  assert(openArchive(once).read('dist/preload.js').equals(openArchive(initial).read('dist/preload.js')));
  assert.equal(openArchive(once).entries.get('native.node').unpacked,true);
  run('apply', resources);
  assert(fs.readFileSync(filename).equals(once), 'Repeated application must be idempotent');
  run('restore', resources);
  assert(fs.readFileSync(filename).equals(initial), 'Restore must preserve preexisting patches');
  run('apply', resources);
  fs.appendFileSync(filename, '\nnewer external change');
  run('restore', resources, false);
  const unsupported = archiveFixture({'package.json':JSON.stringify({version:'99.13.0',main:'main.mjs',type:'module'}),'main.mjs':'export default {};'});
  fs.writeFileSync(filename,unsupported);
  run('apply',resources,false);
  assert(fs.readFileSync(filename).equals(unsupported));
  fs.writeFileSync(path.join(directory,'translations.json'), JSON.stringify({Hello:'你好',Keep:'保留'}));
  fs.writeFileSync(path.join(directory,'translations.user.json'), JSON.stringify({Hello:'您好',Keep:'',New:'新增'}));
  assert.deepEqual(dictionaryAt(directory),{Hello:'您好',Keep:'保留',New:'新增'});

  // Small DOM fixture reproduces split inline links, late text updates and user/code exclusions.
  class Element {
    constructor(tag, children = [], attributes = {}, blocked = false) { this.tag=tag; this.nodeType=1; this.children=children; this.attributes=attributes; this.blocked=blocked; children.forEach(child=>child.parentElement=this); }
    closest(selector) { for(let item=this; item; item=item.parentElement) { if(item.blocked && selector.includes('script')) return item; if(selector.includes('button') && ['button','label','h1','h2','h3'].includes(item.tag)) return item; } return null; }
    getAttribute(key) {return this.attributes[key] || null;}
    setAttribute(key,value) {this.attributes[key]=value;}
    querySelectorAll() {const result=[]; function walk(item){for(const child of item.children||[])if(child.nodeType===1){result.push(child);walk(child);}}walk(this);return result;}
  }
  const text = value=>({nodeType:3,nodeValue:value});
  const title=text('Sorry, this account is ineligible to use Antigravity');
  const description=text('Your current account is not eligible for Antigravity, because it is not currently available in your location. Learn more by visiting our ');
  const faq=text('FAQ');
  const unknown=text('New future button');
  const conversation=text('New private conversation');
  const code=text('Continue with different account');
  const late=text('Loading');
  const body=new Element('body',[new Element('h1',[title]),new Element('p',[description,new Element('a',[faq])]),new Element('button',[unknown]),new Element('div',[conversation],{},true),new Element('code',[code],{},true),new Element('button',[late]),new Element('input',[],{placeholder:'Search'})]);
  let callback;
  const context={window:{}, document:{body,documentElement:{},createTreeWalker(root){const values=[];function walk(item){for(const child of item.children||[]){if(child.nodeType===3)values.push(child);else walk(child);}}walk(root);let index=0;return{nextNode(){this.currentNode=values[index++];return Boolean(this.currentNode);}};}},Node:{ELEMENT_NODE:1},NodeFilter:{SHOW_TEXT:4},location:{pathname:'/onboarding'},MutationObserver:class{constructor(cb){callback=cb;}observe(){}},requestAnimationFrame:cb=>cb()};
  const dictionary=JSON.parse(fs.readFileSync(path.join(__dirname,'translations.json'),'utf8').replace(/^\uFEFF/,''));
  vm.runInNewContext('('+translateDocument.toString()+')('+JSON.stringify(dictionary)+')',context);
  assert.notEqual(title.nodeValue,'Sorry, this account is ineligible to use Antigravity');
  assert.notEqual(description.nodeValue.trim(),'Your current account is not eligible for Antigravity, because it is not currently available in your location. Learn more by visiting our');
  assert.notEqual(faq.nodeValue,'FAQ');
  assert.equal(conversation.nodeValue,'New private conversation');
  assert.equal(code.nodeValue,'Continue with different account');
  const misses=context.window.__antigravityZhCnTakeMissing();
  assert(misses.includes('New future button'));
  assert(!misses.includes('New private conversation'));
  late.nodeValue='Continue with different account';
  callback([{type:'characterData',target:late}]);
  assert.notEqual(late.nodeValue,'Continue with different account');
  console.log('PASS: future-version fixture, idempotency, restore guards, unrelated/unpacked files, user overrides, screenshot split nodes, late updates and private/code exclusions');
} finally {
  const target=fs.realpathSync(directory);
  assert(target.startsWith(fs.realpathSync(os.tmpdir())+path.sep) && path.basename(target).startsWith('antigravity-zh-regression-'));
  fs.rmSync(target,{recursive:true,force:true});
}
