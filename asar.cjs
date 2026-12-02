'use strict';
const fs = require('fs');
const crypto = require('crypto');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function openArchive(buffer) {
  if (buffer.length < 16 || buffer.readUInt32LE(0) !== 4) throw new Error('不支持的 ASAR 文件头');
  const headerSize = buffer.readUInt32LE(4);
  const jsonSize = buffer.readUInt32LE(12);
  const base = 8 + headerSize;
  if (jsonSize > headerSize - 8 || base > buffer.length) throw new Error('ASAR 文件头越界');
  const header = JSON.parse(buffer.subarray(16, 16 + jsonSize).toString('utf8'));
  const entries = new Map();
  function walk(directory, prefix = '') {
    for (const [name, entry] of Object.entries(directory.files || {})) {
      const filename = prefix ? prefix + '/' + name : name;
      if (entry.files) walk(entry, filename);
      else {
        if (!entry.unpacked && !entry.link) {
          const offset = Number(entry.offset);
          if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(entry.size) || entry.size < 0 || base + offset + entry.size > buffer.length) throw new Error('ASAR 条目越界: ' + filename);
        }
        entries.set(filename, entry);
      }
    }
  }
  walk(header);
  function read(filename) {
    const entry = entries.get(filename);
    if (!entry || entry.unpacked || entry.link) throw new Error('缺少内置文件: ' + filename);
    return buffer.subarray(base + Number(entry.offset), base + Number(entry.offset) + entry.size);
  }
  function replace(changes) {
    const updatedHeader = JSON.parse(JSON.stringify(header));
    const chunks = [];
    let offset = 0;
    function pack(directory, prefix = '') {
      for (const [name, entry] of Object.entries(directory.files || {})) {
        const filename = prefix ? prefix + '/' + name : name;
        if (entry.files) { pack(entry, filename); continue; }
        if (entry.unpacked || entry.link) continue;
        const content = changes.has(filename) ? changes.get(filename) : read(filename);
        if (changes.has(filename)) {
          const blockSize = entry.integrity?.blockSize || 4194304;
          if (!Number.isSafeInteger(blockSize) || blockSize <= 0) throw new Error('无效的 ASAR integrity blockSize');
          const blocks = [];
          for (let i = 0; i < content.length; i += blockSize) blocks.push(hash(content.subarray(i, i + blockSize)));
          entry.integrity = {algorithm:'SHA256', hash:hash(content), blockSize, blocks};
        }
        entry.size = content.length;
        entry.offset = String(offset);
        offset += content.length;
        chunks.push(content);
      }
    }
    for (const filename of changes.keys()) read(filename);
    pack(updatedHeader);
    const json = Buffer.from(JSON.stringify(updatedHeader));
    const payloadSize = Math.ceil((4 + json.length) / 4) * 4;
    const prefix = Buffer.alloc(16);
    prefix.writeUInt32LE(4, 0);
    prefix.writeUInt32LE(payloadSize + 4, 4);
    prefix.writeUInt32LE(payloadSize, 8);
    prefix.writeUInt32LE(json.length, 12);
    const result = Buffer.concat([prefix, json, Buffer.alloc(payloadSize - 4 - json.length), ...chunks]);
    const check = openArchive(result);
    for (const [filename, entry] of entries) {
      if (entry.unpacked || entry.link) continue;
      const expected = changes.get(filename) || read(filename);
      if (!check.read(filename).equals(expected)) throw new Error('归档校验失败: ' + filename);
    }
    return result;
  }
  return {header, entries, read, replace};
}
module.exports = {openArchive, hash};
