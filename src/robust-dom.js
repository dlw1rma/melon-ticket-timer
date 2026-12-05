(function () {
  'use strict';

  if (window.RD && window.RD.__v) return;

  const VERSION = 1;
  const _missSeen = new Set();
  const _missLog = [];
  const _missCbs = [];

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled) return false;
    const rects = el.getClientRects();
    if (!rects || rects.length === 0) return false;
    const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    let s;
    try { s = win.getComputedStyle(el); } catch (e) { return true; }
    if (!s) return true;
    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  }

  function byXPath(xp, scope) {
    try {
      const doc = scope.ownerDocument || scope;
      const ctx = scope.nodeType ? scope : doc;
      const r = doc.evaluate(xp, ctx, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
      return r.singleNodeValue || null;
    } catch (e) { return null; }
  }
  function byXPathAll(xp, scope) {
    const out = [];
    try {
      const doc = scope.ownerDocument || scope;
      const ctx = scope.nodeType ? scope : doc;
      const r = doc.evaluate(xp, ctx, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < r.snapshotLength; i++) out.push(r.snapshotItem(i));
    } catch (e) {}
    return out;
  }

  function textMatch(el, text) {
    if (text == null) return true;
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text instanceof RegExp) return text.test(t);
    return t.indexOf(String(text)) !== -1;
  }

  function nodesFor(cand, scope) {
    if (typeof cand === 'string') cand = { css: cand };
    if (!cand || typeof cand !== 'object') return [];
    let nodes = [];
    if (cand.xpath) nodes = byXPathAll(cand.xpath, scope);
    else if (cand.css) { try { nodes = Array.prototype.slice.call(scope.querySelectorAll(cand.css)); } catch (e) { nodes = []; } }
    if (cand.text != null) nodes = nodes.filter((n) => textMatch(n, cand.text));
    return nodes;
  }

  function query(candidates, opts, wantAll) {
    opts = opts || {};
    const scope = opts.root || document;
    const list = Array.isArray(candidates) ? candidates : [candidates];
    for (let i = 0; i < list.length; i++) {
      let nodes = nodesFor(list[i], scope);
      if (opts.visible !== false) {
        const vis = nodes.filter(isVisible);
        if (vis.length) nodes = vis;
        else if (nodes.length && !wantAll) nodes = [];
      }
      if (nodes.length) return wantAll ? nodes : nodes[0];
    }
    if (opts.name) recordMiss(opts.name, list);
    return wantAll ? [] : null;
  }

  function recordMiss(name, candidates) {
    if (_missSeen.has(name)) return;
    _missSeen.add(name);
    const entry = { name, candidates: candidates.map(descCand), at: Date.now(), url: location.href };
    _missLog.push(entry);
    try { console.warn('[RD] 요소를 못 찾음 — 사이트 구조 변경 의심:', name, entry.candidates); } catch (e) {}
    _missCbs.forEach((cb) => { try { cb(entry); } catch (e) {} });
  }
  function descCand(c) { return typeof c === 'string' ? c : (c.css || c.xpath || JSON.stringify(c)); }

  function watch(groupName, landmarks, opts) {
    opts = opts || {};
    const missing = [];
    (landmarks || []).forEach((lm) => {
      const found = query(lm.sel, { root: opts.root, visible: lm.visible }, false);
      if (!found && !lm.optional) missing.push(lm.name);
    });
    if (missing.length) recordMiss(groupName + ': ' + missing.join(', '), []);
    return { ok: missing.length === 0, missing };
  }

  const _autoReported = new Set();
  function installAutoWatch(sets) {
    if (!Array.isArray(sets) || !sets.length) return;
    const runFor = (set) => {
      const m = set.match;
      const hit = m instanceof RegExp ? m.test(location.href) : location.href.indexOf(String(m)) !== -1;
      const reportKey = set.name + '@' + location.pathname;
      if (!hit || _autoReported.has(reportKey)) return;
      let left = set.retries == null ? 6 : set.retries;
      const gap = set.gap || 1200;
      const tryOnce = () => {
        if (_autoReported.has(reportKey)) return;
        const res = watch(set.name, set.landmarks, {});
        if (res.ok) { _autoReported.add(reportKey); return; }
        if (left-- > 0) { setTimeout(tryOnce, gap); return; }
        _autoReported.add(reportKey);
      };
      setTimeout(tryOnce, set.after || 2500);
    };
    const scan = () => sets.forEach(runFor);
    scan();
    ['pushState', 'replaceState'].forEach((k) => {
      const orig = history[k];
      if (typeof orig === 'function' && !orig.__rd) {
        const wrapped = function () { const r = orig.apply(this, arguments); setTimeout(scan, 0); return r; };
        wrapped.__rd = true;
        try { history[k] = wrapped; } catch (e) {}
      }
    });
    window.addEventListener('popstate', () => setTimeout(scan, 0));
    window.addEventListener('hashchange', () => setTimeout(scan, 0));
  }

  window.RD = {
    __v: VERSION,
    pick: (candidates, opts) => query(candidates, opts, false),
    all: (candidates, opts) => query(candidates, opts, true),
    isVisible,
    watch,
    installAutoWatch,
    onMiss: (cb) => { if (typeof cb === 'function') _missCbs.push(cb); },
    report: () => _missLog.slice(),
    reset: () => { _missSeen.clear(); _missLog.length = 0; _autoReported.clear(); },
  };
})();
