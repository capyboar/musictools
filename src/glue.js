// Capybara Lover main site: C/Wasm browser glue.
// ONLY raw browser-API access (DOM, events, timers, storage, history, fetch, Web Audio nodes,
// native <audio>, media session, microphone, audio session). All app logic lives in main.c.
addToLibrary({
  $CG: {
    H: [null],
    free: [],
    put: function (o) {
      if (o === null || o === undefined) return 0;
      if (this.free.length) { var i = this.free.pop(); this.H[i] = o; return i; }
      this.H.push(o); return this.H.length - 1;
    },
    g: function (h) { return this.H[h]; },
    S: function (p) { return UTF8ToString(p); },
    out: function (s, buf, n) { s = (s === null || s === undefined) ? '' : String(s); stringToUTF8(s, buf, n); return lengthBytesUTF8(s); },
    call: function (name, args) { var f = Module['_' + name]; return f.apply(null, args || []); },
    listeners: {},
    lseq: 0,
    ctxs: {},
    cseq: 0,
    bufs: {},
    bseq: 0,
    raw: {},
    audios: {},
    streams: {},
    timers: {},
    ms: { installed: false, nativeSet: null, metaDesc: null, stateDesc: null, proto: null },
    node: function (cid, n) { return this.ctxs[cid].nodes[n]; },
    param: function (cid, n, p) { var nd = this.node(cid, n); return p === 0 ? nd.gain : p === 1 ? nd.frequency : p === 2 ? nd.Q : p === 3 ? nd.playbackRate : p === 4 ? nd.threshold : p === 5 ? nd.knee : p === 6 ? nd.ratio : p === 7 ? nd.attack : nd.release; },
    addNode: function (cid, n) { var C = this.ctxs[cid]; C.nodes.push(n); return C.nodes.length - 1; }
  },

  // ---------- handles ----------
  cg_release: function (h) { if (h > 0) { CG.H[h] = null; CG.free.push(h); } },
  cg_window: function () { return CG.put(window); },
  cg_document: function () { return CG.put(document); },
  cg_same: function (a, b) { return CG.H[a] === CG.H[b] ? 1 : 0; },
  cg_is_null: function (h) { var o = CG.H[h]; return (o === null || o === undefined) ? 1 : 0; },

  // ---------- time ----------
  cg_now: function () { return performance.now(); },
  cg_wallclock: function () { return Date.now(); },
  cg_nav_reload: function () {
    var e = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    return ((e && e.type === 'reload') || (performance.navigation && performance.navigation.type === 1)) ? 1 : 0;
  },

  // ---------- DOM lookup / creation ----------
  cg_by_id: function (id) { return CG.put(document.getElementById(CG.S(id))); },
  cg_qs: function (root, sel) { var r = root ? CG.H[root] : document; return r && r.querySelector ? CG.put(r.querySelector(CG.S(sel))) : 0; },
  cg_qsa: function (root, sel) { var r = root ? CG.H[root] : document; return CG.put(Array.prototype.slice.call(r.querySelectorAll(CG.S(sel)))); },
  cg_len: function (list) { var l = CG.H[list]; return l ? l.length : 0; },
  cg_item: function (list, i) { var l = CG.H[list]; return l && l[i] ? CG.put(l[i]) : 0; },
  cg_create: function (tag) { return CG.put(document.createElement(CG.S(tag))); },
  cg_fragment: function () { return CG.put(document.createDocumentFragment()); },
  cg_append: function (p, c) { var P = CG.H[p], C = CG.H[c]; if (P && C) P.appendChild(C); },
  cg_remove_child: function (p, c) { var P = CG.H[p], C = CG.H[c]; if (P && C) { try { P.removeChild(C); } catch (e) {} } },
  cg_first_child: function (p) { var P = CG.H[p]; return P ? CG.put(P.firstChild) : 0; },
  cg_body: function () { return CG.put(document.body); },
  cg_head: function () { return CG.put(document.head); },
  cg_doc_el: function () { return CG.put(document.documentElement); },
  cg_active: function () { return CG.put(document.activeElement); },
  cg_parent: function (h) { var e = CG.H[h]; return CG.put(e ? e.parentNode : null); },
  cg_closest: function (h, sel) { var e = CG.H[h]; if (e && e.nodeType !== 1) e = e.parentNode; return CG.put(e && e.closest ? e.closest(CG.S(sel)) : null); },
  cg_contains: function (p, c) { var P = CG.H[p], C = CG.H[c]; if (!P || !C) return 0; if (C.nodeType !== 1) C = C.parentNode; return (C && P.contains(C)) ? 1 : 0; },
  cg_node_type: function (h) { var e = CG.H[h]; return e ? e.nodeType : 0; },
  cg_tag_is: function (h, tag) { var e = CG.H[h]; return e && e.tagName === CG.S(tag) ? 1 : 0; },
  cg_element_from_point: function (x, y) { return CG.put(document.elementFromPoint(x, y)); },

  // ---------- text / attributes / classes / style ----------
  cg_set_text: function (h, s) { var e = CG.H[h]; if (e) e.textContent = CG.S(s); },
  cg_get_html: function (h, buf, n) { var e = CG.H[h]; return CG.out(e ? e.innerHTML : '', buf, n); },
  cg_html_len: function (h) { var e = CG.H[h]; return e ? lengthBytesUTF8(e.innerHTML) : 0; },
  cg_set_html: function (h, s) { var e = CG.H[h]; if (e) e.innerHTML = CG.S(s); },
  cg_set_attr: function (h, n, v) { var e = CG.H[h]; if (e) e.setAttribute(CG.S(n), CG.S(v)); },
  cg_remove_attr: function (h, n) { var e = CG.H[h]; if (e) { try { e.removeAttribute(CG.S(n)); } catch (x) {} } },
  cg_has_attr: function (h, n) { var e = CG.H[h]; return e && e.hasAttribute && e.hasAttribute(CG.S(n)) ? 1 : 0; },
  cg_get_attr: function (h, n, buf, len) { var e = CG.H[h]; var v = e && e.getAttribute ? e.getAttribute(CG.S(n)) : null; if (v === null) return -1; CG.out(v, buf, len); return lengthBytesUTF8(v); },
  cg_data_get: function (h, n, buf, len) { var e = CG.H[h]; var v = e && e.dataset ? e.dataset[CG.S(n)] : undefined; if (v === undefined) return -1; CG.out(v, buf, len); return lengthBytesUTF8(v); },
  cg_data_set: function (h, n, v) { var e = CG.H[h]; if (e && e.dataset) e.dataset[CG.S(n)] = CG.S(v); },
  cg_data_has: function (h, n) { var e = CG.H[h]; return e && e.dataset && e.dataset[CG.S(n)] !== undefined ? 1 : 0; },
  cg_class: function (h, c, mode) {
    var e = CG.H[h]; if (!e || !e.classList) return 0;
    c = CG.S(c);
    if (mode === 1) e.classList.add(c);
    else if (mode === 0) e.classList.remove(c);
    else if (mode === 2) e.classList.toggle(c, true);
    else if (mode === 3) e.classList.toggle(c, false);
    return e.classList.contains(c) ? 1 : 0;
  },
  cg_style_set: function (h, p, v) { var e = CG.H[h]; if (e) e.style.setProperty(CG.S(p), CG.S(v)); },
  cg_style_get: function (h, p, buf, n) { var e = CG.H[h]; return CG.out(e ? e.style[CG.S(p)] : '', buf, n); },
  cg_style_assign: function (h, p, v) { var e = CG.H[h]; if (e) e.style[CG.S(p)] = CG.S(v); },
  cg_set_value: function (h, s) { var e = CG.H[h]; if (e) e.value = CG.S(s); },
  cg_get_value: function (h, buf, n) { var e = CG.H[h]; return CG.out(e ? e.value : '', buf, n); },
  cg_value_len: function (h) { var e = CG.H[h]; return e ? lengthBytesUTF8(String(e.value)) : 0; },
  cg_sel: function (h, which) { var e = CG.H[h]; if (!e) return 0; var v = which ? e.selectionEnd : e.selectionStart; return (v === null || v === undefined) ? 0 : v; },
  cg_set_disabled: function (h, v) { var e = CG.H[h]; if (e) e.disabled = !!v; },
  cg_blur: function (h) { var e = CG.H[h]; if (e && e.blur) e.blur(); },
  cg_rect: function (h, which) { var e = CG.H[h]; if (!e) return 0; var r = e.getBoundingClientRect(); return which === 0 ? r.left : which === 1 ? r.width : which === 2 ? r.top : r.height; },
  cg_inner: function (which) { return which ? window.innerHeight : window.innerWidth; },
  cg_capture: function (h, pid, release) { var e = CG.H[h]; if (!e) return; try { if (release) e.releasePointerCapture(pid); else e.setPointerCapture(pid); } catch (err) {} },
  cg_has_capture: function (h, pid) { var e = CG.H[h]; try { return e && e.hasPointerCapture(pid) ? 1 : 0; } catch (err) { return 0; } },
  cg_hidden: function () { return document.hidden ? 1 : 0; },
  cg_vis_hidden: function () { return document.visibilityState === 'hidden' ? 1 : 0; },
  cg_ready_complete: function () { return document.readyState === 'complete' ? 1 : 0; },
  cg_clear_selection: function () { try { var s = window.getSelection && window.getSelection(); if (s && s.rangeCount && !s.isCollapsed) s.removeAllRanges(); } catch (x) {} },
  cg_mq: function (q) { try { return window.matchMedia && window.matchMedia(CG.S(q)).matches ? 1 : 0; } catch (e) { return 0; } },
  cg_max_touch: function () { return navigator.maxTouchPoints || 0; },
  cg_ua: function (buf, n) { return CG.out(navigator.userAgent || '', buf, n); },
  cg_scroll_top: function () { try { window.scrollTo(0, 0); } catch (e) {} },
  cg_secure: function () { return window.isSecureContext ? 1 : 0; },

  // ---------- storage ----------
  cg_store_get: function (which, k, buf, n) {
    var v = null;
    try { v = (which ? sessionStorage : localStorage).getItem(CG.S(k)); } catch (e) { return -2; }
    if (v === null) return -1;
    return CG.out(v, buf, n);
  },
  cg_store_set: function (which, k, v) { try { (which ? sessionStorage : localStorage).setItem(CG.S(k), CG.S(v)); } catch (e) {} },
  cg_store_remove: function (which, k) { try { (which ? sessionStorage : localStorage).removeItem(CG.S(k)); } catch (e) {} },

  // ---------- JS-exact number conversion / formatting ----------
  cg_parse_int: function (s) { return parseInt(CG.S(s), 10); },
  cg_parse_float: function (s) { return parseFloat(CG.S(s)); },
  cg_fmt_fixed: function (x, d, buf, n) { return CG.out(Number(x).toFixed(d), buf, n); },
  cg_fmt_num: function (x, buf, n) { return CG.out(String(x), buf, n); },

  // ---------- timers / raf / idle ----------
  cg_timeout: function (id, ms) { return setTimeout(function () { CG.call('c_timeout', [id]); }, ms); },
  cg_clear_timeout: function (t) { clearTimeout(t); },
  cg_raf: function (id) { return requestAnimationFrame(function (t) { CG.call('c_raf', [id, t]); }); },
  cg_caf: function (id) { cancelAnimationFrame(id); },
  cg_idle: function (ms) {
    if (window.requestIdleCallback) requestIdleCallback(function () { CG.call('c_idle'); }, { timeout: ms });
    else setTimeout(function () { CG.call('c_idle'); }, 600);
  },

  // ---------- events ----------
  cg_on: function (target, type, cb, capture, passive, nonpassive) {
    var t = CG.H[target]; if (!t || !t.addEventListener) return 0;
    var opts = { capture: !!capture };
    if (passive) opts.passive = true;
    if (nonpassive) opts.passive = false;
    var fn = function (e) {
      var eh = CG.put(e);
      var r = CG.call('c_event', [cb, eh]);
      if (CG.refresh) CG.refresh();
      if (r && e.cancelable) e.preventDefault();
      CG.H[eh] = null; CG.free.push(eh);
    };
    t.addEventListener(CG.S(type), fn, opts);
    var id = ++CG.lseq;
    CG.listeners[id] = { t: t, type: CG.S(type), fn: fn, opts: opts };
    return id;
  },
  cg_off: function (id) {
    var L = CG.listeners[id]; if (!L) return;
    try { L.t.removeEventListener(L.type, L.fn, L.opts); } catch (e) {}
    delete CG.listeners[id];
  },
  cg_ev_target: function (e) { var E = CG.H[e]; return E ? CG.put(E.target) : 0; },
  cg_ev_num: function (e, which) {
    var E = CG.H[e]; if (!E) return 0;
    switch (which) {
      case 0: return E.pointerId || 0;
      case 1: return E.pointerType === 'mouse' ? 1 : E.pointerType === 'touch' ? 2 : E.pointerType === 'pen' ? 3 : 0;
      case 2: return E.button === undefined ? 0 : E.button;
      case 3: return E.clientX || 0;
      case 4: return E.clientY || 0;
      case 5: return E.isPrimary === false ? 0 : 1;
      case 6: return E.detail || 0;
      case 7: return E.repeat ? 1 : 0;
      case 8: return (E.metaKey || E.ctrlKey || E.altKey) ? 1 : 0;
      case 9: return E.cancelable ? 1 : 0;
      case 10: return E.defaultPrevented ? 1 : 0;
      case 11: return E.persisted ? 1 : 0;
      case 12: return E.key ? E.key.length : 0;
      case 13: return (E.metaKey || E.ctrlKey || E.shiftKey || E.altKey) ? 1 : 0;
    }
    return 0;
  },
  cg_ev_str: function (e, which, buf, n) {
    var E = CG.H[e]; if (!E) return CG.out('', buf, n);
    var v = '';
    if (which === 0) v = E.key || '';
    else if (which === 1) v = E.code || '';
    else if (which === 2) v = E.data || '';
    else if (which === 3) v = E.pointerType || '';
    return CG.out(v, buf, n);
  },
  cg_list_num: function (list, i) { var l = CG.H[list]; return l ? +l[i] : 0; },
  cg_ev_touches: function (e, which) {
    var E = CG.H[e]; if (!E) return CG.put([]);
    var l = which === 0 ? E.changedTouches : E.touches;
    var ids = []; if (l) for (var i = 0; i < l.length; i++) ids.push(l[i].identifier);
    return CG.put(ids);
  },

  // ---------- location / history ----------
  cg_pathname: function (buf, n) { return CG.out(location.pathname, buf, n); },
  cg_href: function (buf, n) { return CG.out(location.href, buf, n); },
  cg_origin: function (buf, n) { return CG.out(location.origin, buf, n); },
  cg_set_href: function (u) { location.href = CG.S(u); },
  cg_reload: function () { location.reload(); },
  cg_push_state: function (route) { history.pushState({ capy: CG.S(route) }, '', CG.S(route)); },
  cg_replace_state: function (route) { try { history.replaceState({ capy: CG.S(route) }, '', location.href); } catch (e) {} },
  cg_set_title: function (t) { document.title = CG.S(t); },
  cg_resolve_url: function (href, buf, n, which) {
    try {
      var u = new URL(CG.S(href), location.href);
      if (which === 0) return u.origin === location.origin ? 1 : 0;
      return CG.out(u.pathname, buf, n);
    } catch (e) { return which === 0 ? 0 : -1; }
  },

  // ---------- fetch / template parsing ----------
  cg_fetch_text: function (url, cb) {
    fetch(CG.S(url), { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (t) {
      var n = lengthBytesUTF8(t) + 1; var p = _malloc(n); stringToUTF8(t, p, n);
      CG.call('c_fetch_text', [cb, 1, p]); _free(p); if (CG.refresh) CG.refresh();
    }).catch(function () { CG.call('c_fetch_text', [cb, 0, 0]); });
  },
  cg_fetch_bytes: function (url, cb) {
    fetch(CG.S(url)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (ab) { var id = ++CG.bseq; CG.raw[id] = ab; CG.call('c_fetch_bytes', [cb, 1, id]); })
      .catch(function () { CG.call('c_fetch_bytes', [cb, 0, 0]); });
  },
  cg_parse_main: function (html) {
    var doc = new DOMParser().parseFromString(CG.S(html), 'text/html');
    var m = doc.querySelector('main');
    return m ? CG.put(m) : 0;
  },
  cg_sw_register: function () { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {}); },

  // ---------- audio session ----------
  cg_has_session: function () { return ('audioSession' in navigator) ? 1 : 0; },
  cg_session_set: function (t) { if ('audioSession' in navigator) { try { navigator.audioSession.type = CG.S(t); } catch (e) {} } },
  cg_session_is: function (t) { try { return ('audioSession' in navigator) && navigator.audioSession.type === CG.S(t) ? 1 : 0; } catch (e) { return 0; } },

  // ---------- Web Audio ----------
  cg_audio_supported: function () { return (window.AudioContext || window.webkitAudioContext) ? 1 : 0; },
  cg_ctx_new: function (sr) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return 0;
    var c = null;
    if (sr > 0) { try { c = new AC({ sampleRate: sr }); } catch (e) { c = null; } }
    if (!c) { try { c = new AC(); } catch (e) { return 0; } }
    var id = ++CG.cseq;
    CG.ctxs[id] = { ctx: c, nodes: [null], bufs: {} };
    return id;
  },
  cg_offline_new: function () {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return 0;
    var c = null; try { c = new OAC(1, 1, 44100); } catch (e) { return 0; }
    var id = ++CG.cseq; CG.ctxs[id] = { ctx: c, nodes: [null], bufs: {} };
    return id;
  },
  cg_ctx_state: function (id) {
    var C = CG.ctxs[id]; if (!C) return 0;
    var s = C.ctx.state;
    return s === 'running' ? 1 : s === 'suspended' ? 2 : s === 'interrupted' ? 3 : s === 'closed' ? 4 : 5;
  },
  cg_ctx_time: function (id) { var C = CG.ctxs[id]; return C ? C.ctx.currentTime : 0; },
  cg_ctx_rate: function (id) { var C = CG.ctxs[id]; return C ? C.ctx.sampleRate : 0; },
  cg_ctx_resume: function (id) { var C = CG.ctxs[id]; if (!C) return; try { var p = C.ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
  cg_ctx_resume_cb: function (id, cb) {
    var C = CG.ctxs[id]; if (!C) return;
    try { var p = C.ctx.resume(); if (p && p.then) p.then(function () { CG.call('c_resume_done', [cb, id]); }, function () {}); } catch (e) {}
  },
  cg_ctx_close: function (id) { var C = CG.ctxs[id]; if (!C) return; try { var p = C.ctx.close(); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
  cg_ctx_watch: function (id) {
    var C = CG.ctxs[id]; if (!C) return;
    try { C.ctx.addEventListener('statechange', function () { CG.call('c_ctx_state', [id]); }); } catch (e) {}
  },
  cg_node: function (cid, kind) {
    var x = CG.ctxs[cid].ctx; var n;
    if (kind === 1) n = x.createGain();
    else if (kind === 2) n = x.createBiquadFilter();
    else if (kind === 3) n = x.createOscillator();
    else if (kind === 4) n = x.createBufferSource();
    else if (kind === 5) n = x.createDynamicsCompressor();
    else if (kind === 6) { n = x.createAnalyser(); }
    return CG.addNode(cid, n);
  },
  cg_stream_source: function (cid, sid) {
    var n = CG.ctxs[cid].ctx.createMediaStreamSource(CG.streams[sid]);
    return CG.addNode(cid, n);
  },
  cg_dest: function (cid) { var C = CG.ctxs[cid]; if (C.dest === undefined) C.dest = CG.addNode(cid, C.ctx.destination); return C.dest; },
  cg_connect: function (cid, a, b) { CG.node(cid, a).connect(CG.node(cid, b)); },
  cg_disconnect: function (cid, a) { try { CG.node(cid, a).disconnect(); } catch (e) {} },
  cg_start: function (cid, n, when, hasWhen) { var s = CG.node(cid, n); if (hasWhen) s.start(when); else s.start(); },
  cg_stop: function (cid, n, when, hasWhen) { var s = CG.node(cid, n); try { if (hasWhen) s.stop(when); else s.stop(); } catch (e) {} },
  cg_set_type: function (cid, n, t) { CG.node(cid, n).type = CG.S(t); },
  cg_src_loop: function (cid, n, on, start, end) { var s = CG.node(cid, n); s.loop = !!on; if (on) { s.loopStart = start; s.loopEnd = end; } },
  cg_analyser_fft: function (cid, n, size) { CG.node(cid, n).fftSize = size; },
  cg_analyser_read: function (cid, n, ptr, len) { CG.node(cid, n).getFloatTimeDomainData(new Float32Array(HEAPF32.buffer, ptr, len)); },
  cg_param: function (cid, n, p, op, v, t, v0) {
    var P = CG.param(cid, n, p);
    if (op === 0) P.value = v;
    else if (op === 1) P.setValueAtTime(v, t);
    else if (op === 2) P.linearRampToValueAtTime(v, t);
    else if (op === 3) P.exponentialRampToValueAtTime(v, t);
    else if (op === 4) P.setTargetAtTime(v, t, v0);
    else if (op === 5) P.cancelScheduledValues(t);
    return P.value;
  },
  cg_buffer_new: function (cid, len, sr) {
    var C = CG.ctxs[cid]; var b = C.ctx.createBuffer(1, len, sr);
    return CG.put(b);
  },
  cg_buffer_fill: function (bh, ptr, len) { var b = CG.H[bh]; b.getChannelData(0).set(new Float32Array(HEAPF32.buffer, ptr, len)); },
  cg_buffer_read: function (bh, ptr, len) { var b = CG.H[bh]; new Float32Array(HEAPF32.buffer, ptr, len).set(b.getChannelData(0).subarray(0, len)); },
  cg_buffer_len: function (bh) { var b = CG.H[bh]; return b ? b.length : 0; },
  cg_buffer_duration: function (bh) { var b = CG.H[bh]; return b ? b.duration : 0; },
  cg_src_buffer: function (cid, n, bh) { CG.node(cid, n).buffer = CG.H[bh]; },
  cg_src_onended: function (cid, n, cb) { var s = CG.node(cid, n); s.onended = function () { CG.call('c_src_ended', [cb]); }; },
  cg_silent_tick: function (cid) {
    var c = CG.ctxs[cid].ctx;
    try { var b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) {}
  },
  cg_noise_fill: function (cid, bh) { var d = CG.H[bh].getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; },
  cg_decode: function (cid, rawId, cb) {
    var c = CG.ctxs[cid].ctx;
    var ab = CG.raw[rawId];
    if (!ab) { CG.call('c_decoded', [cb, 0]); return; }
    var copy = ab.slice(0);
    var done = false;
    var ok = function (buf) { if (done) return; done = true; CG.call('c_decoded', [cb, buf ? CG.put(buf) : 0]); };
    var bad = function () { if (done) return; done = true; CG.call('c_decoded', [cb, 0]); };
    var ret;
    try { ret = c.decodeAudioData(copy, ok, bad); } catch (e) { bad(); return; }
    if (ret && ret.then) ret.then(ok, bad);
  },

  // ---------- microphone ----------
  cg_has_gum: function () { return (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) ? 1 : 0; },
  cg_gum: function (cb) {
    var opts = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
    navigator.mediaDevices.getUserMedia(opts).then(function (s) {
      var id = CG.put(s); CG.streams[id] = s; CG.call('c_gum', [cb, 1, id, 0]);
    }, function (err) {
      var n = err && err.name; var code = 9;
      if (n === 'NotAllowedError' || n === 'PermissionDeniedError') code = 1;
      else if (n === 'SecurityError') code = 2;
      else if (n === 'NotFoundError' || n === 'DevicesNotFoundError') code = 3;
      else if (n === 'NotReadableError' || n === 'TrackStartError') code = 4;
      else if (n === 'OverconstrainedError') code = 5;
      var msg = err && err.message ? String(err.message) : '';
      var len = lengthBytesUTF8(msg) + 1; var p = _malloc(len); stringToUTF8(msg, p, len);
      CG.call('c_gum', [cb, 0, code, p]); _free(p);
    });
  },
  cg_stream_stop: function (sid) { var s = CG.streams[sid]; if (s) s.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); },
  cg_stream_live: function (sid) { var s = CG.streams[sid]; return s && s.getTracks().some(function (t) { return t.readyState === 'live'; }) ? 1 : 0; },

  // ---------- native <audio> (silent reclaim element) ----------
  cg_audio_new: function (src) {
    try { var a = src ? new Audio(CG.S(src)) : new Audio(); var id = CG.put(a); CG.audios[id] = a; return id; } catch (e) { return 0; }
  },
  cg_audio_prop: function (id, which, v) {
    var a = CG.H[id]; if (!a) return 0;
    switch (which) {
      case 0: a.preload = v ? 'auto' : 'none'; return 0;
      case 1: a.loop = !!v; return 0;
      case 2: a.playsInline = !!v; return 0;
      case 3: a.muted = !!v; return 0;
      case 4: a.volume = v; return 0;
      case 5: return a.paused ? 1 : 0;
      case 6: return a.currentTime;
      case 7: try { a.currentTime = v; return 1; } catch (e) { return 0; }
      case 8: return a.duration;
      case 9: return a.readyState;
    }
    return 0;
  },
  cg_audio_play: function (id) { var a = CG.H[id]; if (!a) return; try { var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
  cg_audio_attr: function (id, n, v) { var a = CG.H[id]; if (a) a.setAttribute(CG.S(n), CG.S(v)); },

  // ---------- media session ----------
  cg_ms_available: function () { return ('mediaSession' in navigator) ? 1 : 0; },
  cg_ms_set_handler: function (k) {
    if (!('mediaSession' in navigator)) return;
    var names = ['play', 'pause', 'stop'];
    try { navigator.mediaSession.setActionHandler(names[k], function () { CG.call('c_ms_metro_action', [k]); }); } catch (e) {}
  },
  cg_ms_meta_native: function (which, bpm) {
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: 'Metronome \u00b7 ' + bpm + ' BPM', artist: 'Capybara Lover', album: 'capybaralover.com' }); } catch (e) {}
  },
  cg_ms_state_set: function (playing) { if (!('mediaSession' in navigator)) return; try { navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch (e) {} },

  // ---------- debug/test surface expected by existing tests ----------
  cg_debug_install: function () {
    var M = Module;
    var S = function (p) { return p ? UTF8ToString(p) : ''; };
    var sess = function () { return ('audioSession' in navigator) ? navigator.audioSession.type : null; };
    var list = function (what) {
      var p = M._malloc(128 * 4);
      var n = M._c_dbg_list(what, p);
      var a = Array.from(new Int32Array(HEAP32.buffer, p, n));
      M._free(p);
      return a;
    };
    var cstr = function (fn, r) { var n = lengthBytesUTF8(r) + 1, p = M._malloc(n); stringToUTF8(r, p, n); fn(p); M._free(p); };
    window.__capyWasm = true;
    window.__spa = {
      get route() { return S(M._c_dbg_s(7)); },
      navigate: function (r) { cstr(M._c_dbg_navigate, String(r)); if (CG.refresh) CG.refresh(); },
      routes: ['/', '/metronome/', '/tuner/', '/piano/']
    };
    var metro = {
      get bpm() { return M._c_dbg_i(1); }, get tone() { return S(M._c_dbg_s(1)); }, get playing() { return !!M._c_dbg_i(2); },
      get ctxState() { return M._c_dbg_s(2) ? S(M._c_dbg_s(2)) : null; }, get session() { return sess(); },
      get engine() { return 'loop'; }, get beats() { return M._c_dbg_i(3); }, get liveSources() { return M._c_dbg_i(4); },
      get stale() { return !!M._c_dbg_i(5); }, get sampleRate() { var r = M._c_dbg_d(1); return r ? r : null; },
      loopInfo: function () {
        var p = M._malloc(64);
        var ok = M._c_dbg_loop_info(p, p + 8, p + 16, p + 24, p + 28, p + 32, p + 36);
        var o = null;
        if (ok) {
          var dv = new DataView(HEAPU8.buffer, p, 64);
          o = { loop: !!dv.getInt32(0, true), loopStart: dv.getFloat64(8, true), loopEnd: dv.getFloat64(16, true), len: dv.getInt32(24, true), bpm: dv.getInt32(28, true), tone: ['wood','mech','crisp','soft'][dv.getInt32(32, true)], pending: !!dv.getInt32(36, true) };
        }
        M._free(p);
        return o;
      },
      loopData: function (name, b) {
        var id = ['wood','mech','crisp','soft'].indexOf(name); if (id < 0) id = 0;
        var p = M._malloc(262144 * 4);
        var n = M._c_dbg_loop_data(id, b, p);
        var a = Array.from(new Float32Array(HEAPF32.buffer, p, n));
        M._free(p);
        return a;
      },
      clickData: function (name) {
        var id = ['wood','mech','crisp','soft'].indexOf(name); if (id < 0) id = 0;
        var p = M._malloc(131072 * 4);
        var n = M._c_dbg_click_data(id, p);
        var a = Array.from(new Float32Array(HEAPF32.buffer, p, n));
        M._free(p);
        return a;
      },
      ensure: function () { M._c_dbg_metro_ctx(); return null; }
    };
    var piano = {
      get baseOct() { return M._c_dbg_i(6); }, get sustain() { return !!M._c_dbg_i(7); }, get stacked() { return !!M._c_dbg_i(8); }, get layout() { return M._c_dbg_i(9); },
      rows: function () { var kb = document.getElementById('kb'); return kb ? kb.querySelectorAll('.kb').length : 0; },
      held: function () { return list(1); }, voices: function () { return list(2); }, sustained: function () { return list(3); },
      samples: function () { return { fetched: M._c_dbg_i(17), failed: M._c_dbg_i(18), decoded: M._c_dbg_i(19), ready: !!M._c_dbg_i(20) }; },
      voiceKind: function (m) { var k = M._c_dbg_voice_kind(m); return k < 0 ? null : (k === 0 ? 'sample' : 'fallback'); },
      get ctxState() { return M._c_dbg_s(3) ? S(M._c_dbg_s(3)) : null; }, get session() { return sess(); }, get stale() { return !!M._c_dbg_i(10); },
      press: function (m) { M._c_dbg_press(m); }, release: function (m) { M._c_dbg_release(m); }, setSustain: function (on) { M._c_dbg_sustain(on ? 1 : 0); },
      ensureCtx: function () { M._c_dbg_piano_ctx(); return null; }
    };
    var tuner = {
      detectPitch: function (x, sr, tracking) {
        new Float32Array(HEAPF32.buffer, M._c_dbg_yin_ptr(), x.length).set(x);
        return M._c_dbg_detect(x.length, sr, tracking ? 1 : 0);
      },
      get running() { return !!M._c_dbg_i(11); }, get starting() { return !!M._c_dbg_i(12); }, get refA() { return M._c_dbg_i(13); },
      get ctxState() { return M._c_dbg_s(4) ? S(M._c_dbg_s(4)) : null; }, get streamLive() { return !!M._c_dbg_stream_live(); },
      get toneIdx() { return M._c_dbg_i(14); }, get tonePlaying() { return !!M._c_dbg_i(15); }, get toneCtxState() { return M._c_dbg_s(5) ? S(M._c_dbg_s(5)) : null; },
      get toneStale() { return !!M._c_dbg_i(16); }, get toneLevel() { return M._c_dbg_d(2); },
      toneFreqs: function () {
        var p = M._malloc(32);
        var n = M._c_dbg_tone_freqs(p);
        var a = n ? Array.from(new Float64Array(HEAPF64.buffer, p, n)).map(function (x) { return +x.toFixed(2); }) : null;
        M._free(p);
        return a;
      },
      get session() { return sess(); }
    };
    var refresh = function () {
      window.__metronome = M._c_dbg_mounted(1) ? metro : null;
      window.__tuner = M._c_dbg_mounted(2) ? tuner : null;
      window.__piano = M._c_dbg_mounted(3) ? piano : null;
    };
    CG.refresh = refresh;
    refresh();
    ['click', 'popstate', 'pointerup', 'keyup'].forEach(function (t) { window.addEventListener(t, function () { setTimeout(refresh, 0); }, true); });
    
  },

  $CG__postset: "CG.msOther = [null, null, null];"
});
