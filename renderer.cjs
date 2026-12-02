'use strict';
// Self-contained: serialized into the application page without Node privileges.
function translateDocument(dictionary) {
  if (window.__antigravityZhCnV2) return;
  window.__antigravityZhCnV2 = true;
  document.documentElement.lang = 'zh-CN';
  const blocked = 'script,style,pre,code,kbd,samp,textarea,input,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.monaco-editor,.xterm,[data-message-author-role],[data-role="user"],[data-role="assistant"],[data-testid*="message"],[data-testid*="chat-history"],[class*="markdown"],[class*="prose"],[class*="terminal"],[class*="editor-content"]';
  const missing = new Set();
  const normalizedDictionary = Object.fromEntries(Object.entries(dictionary).map(([key,value]) => [key.replace(/\s+/g, ' ').trim(),value]));
  const translations = new Set(Object.values(dictionary));
  function isCandidate(text) {
    return text.length >= 2 && text.length <= 400 && /[A-Za-z]{2}/.test(text) &&
      !/[\u3400-\u9fff]/.test(text) && !/(?:https?:|file:|[\\/]|@|Bearer |sk-|AIza|\b[A-Za-z0-9_-]{32,}\b)/i.test(text) &&
      !/[{}<>`=]/.test(text) && !translations.has(text);
  }
  function translate(text, collect) {
    const key = text.trim();
    const normalized = key.replace(/\s+/g, ' ');
    if (Object.hasOwn(normalizedDictionary, normalized) && normalizedDictionary[normalized]) return text.replace(key, normalizedDictionary[normalized]);
    // Punctuation may be split into separate text nodes by inline links.
    const withoutPeriod = key.replace(/\.$/, '');
    if (key !== withoutPeriod && Object.hasOwn(dictionary, withoutPeriod) && dictionary[withoutPeriod]) return text.replace(key, dictionary[withoutPeriod] + '。');
    if (collect && missing.size < 3000 && isCandidate(key)) missing.add(key);
    return text;
  }
  function blockedElement(element) {
    return !element || Boolean(element.closest(blocked));
  }
  function visit(root) {
    if (!root || root.nodeType !== Node.ELEMENT_NODE || root.closest(blocked.replace('input,', ''))) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (blockedElement(parent)) continue;
      // Restrict unknown-text collection to explicit controls, labels and onboarding pages.
      const collect = /\/(?:onboarding|login|welcome)(?:\/|$)/.test(location.pathname) ||
        Boolean(parent.closest('button,label,[role="button"],[role="menuitem"],[role="tab"],h1,h2,h3,[role="dialog"]'));
      const next = translate(node.nodeValue, collect);
      if (next !== node.nodeValue) node.nodeValue = next;
    }
    for (const element of [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')]) {
      // Text inputs are excluded from text walking but their UI attributes can be translated.
      if (element.closest(blocked.replace('input,', ''))) continue;
      for (const attribute of ['placeholder', 'title', 'aria-label']) {
        const value = element.getAttribute(attribute);
        if (!value) continue;
        const next = translate(value, true);
        if (next !== value) element.setAttribute(attribute, next);
      }
    }
  }
  const roots = new Set();
  let scheduled = false;
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') roots.add(record.target.parentElement);
      else if (record.type === 'attributes') roots.add(record.target);
      else for (const node of record.addedNodes) roots.add(node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
    }
    if (!scheduled && roots.size) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const pending = [...roots];
        roots.clear();
        pending.forEach(visit);
      });
    }
  });
  visit(document.body);
  observer.observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['placeholder','title','aria-label']});
  // Only UI strings are returned; page URLs, account data and DOM HTML are never exported.
  window.__antigravityZhCnTakeMissing = () => {
    const result = [...missing];
    missing.clear();
    return result;
  };
}
module.exports = translateDocument;
