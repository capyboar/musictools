/* ======================= metronome (capy-pages.js) ======================= */
static int M_off[96], M_offN = 0;
static void M_on(int t, const char *type, evfn fn, int capture, int passive, int nonpassive) {
  int id = listen(t, type, fn, capture, passive, nonpassive);
  if (M_offN < 96) M_off[M_offN++] = id;
}
static int M_bpmEl, M_rangeEl, M_toggleEl, M_pulseEl, M_minusEl, M_plusEl;
static int M_toneEls[8], M_toneN = 0;
static int M_bpm = 80, M_tone = 0; /* 0 wood 1 mech 2 crisp 3 soft */
static const char *M_TONE_NAME[4] = {"wood", "mech", "crisp", "soft"};
static int M_playing = 0;
static int M_ctx = 0, M_master = 0, M_graphCtx = 0, M_audioStale = 0;
static int M_sharedCtx = 0, M_sharedMaster = 0, M_sharedWatched = 0, M_sharedWatchedCtx = 0;
static int M_mounted = 0, M_swapOn = 0;

typedef struct { int used, tone, bpm, sr, buf, len; double period; } LoopEnt;
static LoopEnt M_loops[20];
static int M_loopN = 0; /* LRU order stored separately */
static int M_loopOrder[20], M_loopOrderN = 0;
static int M_clickBuf[4]; static int M_clickSr[4]; static int M_clickLen[4];

typedef struct { int src, gain, bpm, tone; double start, period; } LoopSrc;
static LoopSrc M_cur; static int M_curOn = 0;
static LoopSrc M_pendOld, M_pendNext; static int M_pending = 0, M_pendTimer = 0;
static int M_liveSources = 0, M_beatCount = 0;
static int M_pulseRaf = 0, M_pulseRafOn = 0;
static int M_flashT = 0, M_flashOn = 0;

static int M_toneId(const char *s) {
  for (int i = 0; i < 4; i++) if (streq(s, M_TONE_NAME[i])) return i;
  return -1;
}

static void M_renderMarks(void);
static void M_syncEngine(void);
static void M_renderBpm(int skipInput) {
  char b[32], c[64];
  if (!skipInput) { snprintf(b, sizeof b, "%d", M_bpm); cg_set_value(M_bpmEl, b); }
  snprintf(b, sizeof b, "%d", M_bpm); cg_set_attr(M_rangeEl, "aria-valuenow", b);
  double p = (M_bpm - 30) / 270.0;
  cg_fmt_num(p * 100, b, sizeof b); snprintf(c, sizeof c, "%s%%", b);
  cg_style_set(M_rangeEl, "--p", c);
  cg_fmt_fixed(p, 4, b, sizeof b);
  cg_style_set(M_rangeEl, "--pn", b);
  M_renderMarks();
}
static void M_save(void) {
  char b[16]; snprintf(b, sizeof b, "%d", M_bpm);
  cg_store_set(0, "capybara.metronome.bpm", b);
  cg_store_set(0, "capybara.metronome.tone", M_TONE_NAME[M_tone]);
}
static void M_setBpmN(int v, int skipInput) {
  int changed = metro_clamp_bpm(v) != M_bpm;
  M_bpm = metro_clamp_bpm(v); M_renderBpm(skipInput); M_save();
  if (changed) M_syncEngine();
}
static void M_setBpmStr(const char *s, int skipInput) {
  double v = cg_parse_int(s);
  if (isnan(v)) return;
  M_setBpmN((int)v, skipInput);
}
static void M_renderTone(void) {
  for (int i = 0; i < M_toneN; i++) {
    char b[32]; cg_data_get(M_toneEls[i], "tone", b, sizeof b);
    cg_set_attr(M_toneEls[i], "aria-pressed", streq(b, M_TONE_NAME[M_tone]) ? "true" : "false");
  }
}

static void M_clearCaches(void) { M_loopN = 0; M_loopOrderN = 0; for (int i = 0; i < 4; i++) M_clickBuf[i] = 0; }

static void M_metroState(int id);
static void M_buildGraph(void) {
  M_ctx = A_ensure();
  if (!M_ctx) return;
  if (!(M_sharedCtx == M_ctx && M_sharedMaster)) {
    int m = cg_node(M_ctx, 1);
    cg_param(M_ctx, m, 0, 0, 1, 0, 0);
    cg_connect(M_ctx, m, cg_dest(M_ctx));
    M_sharedCtx = M_ctx; M_sharedMaster = m;
    M_clearCaches();
  }
  M_master = M_sharedMaster; M_graphCtx = M_ctx;
  if (!M_sharedWatched || M_sharedWatchedCtx != M_sharedCtx) {
    M_sharedWatched = 1; M_sharedWatchedCtx = M_sharedCtx;
    cg_ctx_watch(M_ctx);
  }
}

static void M_unlock(void) {
  if (M_ctx && cg_ctx_state(M_ctx) == 4) { M_ctx = 0; M_master = 0; M_graphCtx = 0; M_curOn = 0; }
  A_unlock();
  int c = A_ctx;
  if (c && (c != M_ctx || !M_master || M_graphCtx != c)) { M_ctx = c; M_master = 0; M_buildGraph(); }
  M_ctx = c;
  M_audioStale = 0;
}

static int M_getClick(int tone) {
  int sr = (int)cg_ctx_rate(M_ctx);
  if (M_clickBuf[tone] && M_clickSr[tone] == sr) return M_clickBuf[tone];
  int n = metro_synth_click(tone, cg_ctx_rate(M_ctx));
  int b = cg_buffer_new(M_ctx, n, cg_ctx_rate(M_ctx));
  cg_buffer_fill(b, capy_click_ptr(), n);
  M_clickBuf[tone] = b; M_clickSr[tone] = sr; M_clickLen[tone] = n;
  return b;
}
static LoopEnt *M_getLoop(int tone, int bpm) {
  int sr = (int)cg_ctx_rate(M_ctx);
  for (int i = 0; i < M_loopN; i++) {
    LoopEnt *L = &M_loops[i];
    if (L->used && L->tone == tone && L->bpm == bpm && L->sr == sr) {
      for (int k = 0; k < M_loopOrderN; k++) if (M_loopOrder[k] == i) { for (int j = k; j < M_loopOrderN - 1; j++) M_loopOrder[j] = M_loopOrder[j + 1]; M_loopOrderN--; break; }
      M_loopOrder[M_loopOrderN++] = i;
      return L;
    }
  }
  int cb = M_getClick(tone);
  cg_buffer_read(cb, capy_click_ptr(), M_clickLen[tone]);
  capy_set_click_len(M_clickLen[tone]);
  int len = metro_build_loop(cg_ctx_rate(M_ctx), bpm);
  int buf = cg_buffer_new(M_ctx, len, cg_ctx_rate(M_ctx));
  cg_buffer_fill(buf, capy_loop_ptr(), len);
  int slot = -1;
  for (int i = 0; i < M_loopN; i++) if (!M_loops[i].used) slot = i;
  if (slot < 0 && M_loopN < 20) slot = M_loopN++;
  if (slot < 0) {
    slot = M_loopOrder[0];
    for (int j = 0; j < M_loopOrderN - 1; j++) M_loopOrder[j] = M_loopOrder[j + 1];
    M_loopOrderN--;
  }
  LoopEnt *L = &M_loops[slot];
  L->used = 1; L->tone = tone; L->bpm = bpm; L->sr = sr; L->buf = buf; L->len = len; L->period = len / cg_ctx_rate(M_ctx);
  M_loopOrder[M_loopOrderN++] = slot;
  while (M_loopOrderN > 20) {
    int old = M_loopOrder[0];
    M_loops[old].used = 0;
    for (int j = 0; j < M_loopOrderN - 1; j++) M_loopOrder[j] = M_loopOrder[j + 1];
    M_loopOrderN--;
  }
  return L;
}

static int M_srcSlot[64]; /* ended callback: slot -> src */
static int M_srcGain[64];
static LoopSrc M_makeLoopSource(void) {
  LoopEnt *L = M_getLoop(M_tone, M_bpm);
  LoopSrc v;
  v.src = cg_node(M_ctx, 4); v.gain = cg_node(M_ctx, 1);
  cg_src_buffer(M_ctx, v.src, L->buf);
  cg_src_loop(M_ctx, v.src, 1, 0, L->len / cg_ctx_rate(M_ctx));
  cg_connect(M_ctx, v.src, v.gain); cg_connect(M_ctx, v.gain, M_master);
  M_liveSources++;
  int slot = -1;
  for (int i = 0; i < 64; i++) if (!M_srcSlot[i]) { slot = i; break; }
  if (slot < 0) slot = 0;
  M_srcSlot[slot] = v.src;
  cg_src_onended(M_ctx, v.src, 1000 + slot);
  M_srcGain[slot] = v.gain;
  v.start = 0; v.period = L->period; v.bpm = M_bpm; v.tone = M_tone;
  return v;
}

static void M_stopPulse(void);
static void M_startPulse(void);
static void M_startLoop(void);
static void M_swapLoop(void);

static void M_cancelPending(void) {
  if (!M_pending) return;
  cg_clear_timeout(M_pendTimer);
  cg_stop(M_ctx, M_pendNext.src, 0, 1);
  cg_param(M_ctx, M_pendNext.gain, 0, 5, 0, 0, 0);
  cg_param(M_ctx, M_pendNext.gain, 0, 1, 0, 0, 0);
  cg_disconnect(M_ctx, M_pendNext.src);
  cg_disconnect(M_ctx, M_pendNext.gain);
  double pn = cg_ctx_time(M_ctx);
  cg_param(M_ctx, M_pendOld.gain, 0, 5, 0, pn, 0);
  double gv = cg_param(M_ctx, M_pendOld.gain, 0, 9, 0, 0, 0);
  cg_param(M_ctx, M_pendOld.gain, 0, 1, gv, pn, 0);
  cg_param(M_ctx, M_pendOld.gain, 0, 2, 0.0001, pn + 0.008, 0);
  M_curOn = 0;
  M_pending = 0;
}
static void M_pendingFire(void) {
  if (M_pending) { M_cur = M_pendNext; M_curOn = 1; M_pending = 0; }
}
static void M_swapLoop(void) {
  if (!M_playing || !M_ctx) return;
  M_cancelPending();
  if (!M_curOn) { M_startLoop(); return; }
  double now = cg_ctx_time(M_ctx);
  LoopSrc old = M_cur;
  int mode = 0;
  double toNext = metro_swap_to_next(now, old.start, old.period, &mode);
  LoopSrc next = M_makeLoopSource();
  if (mode == 0) {
    double t = now + toNext;
    cg_start(M_ctx, next.src, t, 1); next.start = t;
    cg_stop(M_ctx, old.src, t, 1);
    M_pendOld = old; M_pendNext = next; M_pending = 1;
    M_pendTimer = cg_timeout(0x20000, toNext * 1000 + 30);
    M_cur = next; M_curOn = 1;
  } else {
    double t0 = now + 0.005;
    cg_param(M_ctx, old.gain, 0, 5, 0, now, 0);
    double gv = cg_param(M_ctx, old.gain, 0, 9, 0, 0, 0);
    cg_param(M_ctx, old.gain, 0, 1, gv, now, 0);
    cg_param(M_ctx, old.gain, 0, 2, 0.0001, now + 0.008, 0);
    cg_stop(M_ctx, old.src, now + 0.012, 1);
    cg_start(M_ctx, next.src, t0, 1); next.start = t0;
    M_cur = next; M_curOn = 1;
  }
}
static void M_startLoop(void) {
  if (!M_ctx) return;
  LoopSrc v = M_makeLoopSource();
  double t = cg_ctx_time(M_ctx) + 0.02;
  cg_start(M_ctx, v.src, t, 1); v.start = t;
  M_cur = v; M_curOn = 1;
  M_startPulse();
}
static void M_stopLoop(void) {
  if (M_pending) {
    cg_clear_timeout(M_pendTimer);
    cg_stop(M_ctx, M_pendOld.src, 0, 1);
    cg_stop(M_ctx, M_pendNext.src, 0, 1);
    M_pending = 0;
  }
  if (M_curOn) {
    LoopSrc v = M_cur; M_curOn = 0;
    double now = cg_ctx_time(M_ctx);
    cg_param(M_ctx, v.gain, 0, 5, 0, now, 0);
    double gv = cg_param(M_ctx, v.gain, 0, 9, 0, 0, 0);
    cg_param(M_ctx, v.gain, 0, 1, gv, now, 0);
    cg_param(M_ctx, v.gain, 0, 2, 0.0001, now + 0.008, 0);
    cg_stop(M_ctx, v.src, now + 0.012, 1);
  }
  M_stopPulse();
}
static void M_previewClick(void) {
  if (!M_ctx) return;
  int cb = M_getClick(M_tone);
  int n = M_clickLen[M_tone];
  int b = cg_buffer_new(M_ctx, n, cg_ctx_rate(M_ctx));
  /* copy click samples */
  static float tmp[131072];
  cg_buffer_read(cb, tmp, n);
  cg_buffer_fill(b, tmp, n);
  int s = cg_node(M_ctx, 4);
  cg_src_buffer(M_ctx, s, b);
  cg_src_loop(M_ctx, s, 0, 0, 0);
  cg_connect(M_ctx, s, M_master);
  cg_src_onended(M_ctx, s, 2000);
  cg_start(M_ctx, s, cg_ctx_time(M_ctx) + 0.01, 1);
}

static int M_pulseId = 0;
static void M_pulseFrame(void) {
  M_pulseRafOn = 0;
  if (!M_playing || !M_ctx) { cg_class(M_pulseEl, "on", 0); return; }
  if (M_curOn) {
    double el = cg_ctx_time(M_ctx) - M_cur.start;
    if (el >= 0) {
      int beat = 0;
      int on = metro_pulse(cg_ctx_time(M_ctx), M_cur.start, M_cur.period, &beat);
      cg_class(M_pulseEl, "on", on ? 2 : 3);
      if (beat > M_beatCount) M_beatCount = beat;
    }
  }
  M_pulseRaf = cg_raf(M_pulseId);
  M_pulseRafOn = 1;
}
static void M_startPulse(void) { if (!M_pulseRafOn) { M_pulseRaf = cg_raf(M_pulseId); M_pulseRafOn = 1; } }
static void M_stopPulse(void) { if (M_pulseRafOn) cg_caf(M_pulseRaf); M_pulseRafOn = 0; cg_class(M_pulseEl, "on", 0); }

static void M_updateMediaSession(void) {
  if (!cg_ms_available()) return;
  cg_ms_meta_native(1, M_bpm);
  cg_ms_state_set(M_playing);
}
static void M_start(void) {
  M_unlock();
  M_playing = 1;
  M_beatCount = 0;
  M_startLoop();
  cg_set_text(M_toggleEl, "STOP"); cg_class(M_toggleEl, "playing", 1); cg_set_attr(M_toggleEl, "aria-pressed", "true");
  M_updateMediaSession();
}
static void M_stop(void) {
  M_playing = 0;
  M_stopLoop();
  cg_set_text(M_toggleEl, "START"); cg_class(M_toggleEl, "playing", 0); cg_set_attr(M_toggleEl, "aria-pressed", "false");
  M_updateMediaSession();
}
static int metro_is_playing(void) { return M_mounted && M_playing; }
static void M_toggle(void) { if (M_playing) M_stop(); else M_start(); }
static void M_syncEngine(void) {
  if (M_playing) M_swapLoop();
  M_updateMediaSession();
}
static int M_toggleClick(int ev) { M_toggle(); return 0; }

static void M_swap(int newCtx) {
  if (!newCtx) return;
  if (M_pending) { cg_clear_timeout(M_pendTimer); M_pending = 0; }
  M_curOn = 0;
  M_ctx = newCtx; M_master = 0; M_graphCtx = 0; M_clearCaches(); M_audioStale = 0;
  M_stopPulse();
  M_buildGraph();
  if (M_playing) { M_startLoop(); M_startPulse(); }
}

static void M_metroState(int id) {
  if (id != M_sharedCtx) return;
  int s = cg_ctx_state(id);
  if (s == 3) {
    A_markStale();
    if (M_mounted) { M_audioStale = 1; if (M_playing) M_stop(); }
    return;
  }
  if (M_mounted && M_playing && s != 1 && s != 4 && !cg_hidden()) cg_ctx_resume(id);
}

/* hold repeat */
typedef struct { int el, delta, holdT, holdOn, pid, pidOn; double holdStart; } Hold;
static Hold M_hold[2];
static void M_clearTaps(void);
static void M_holdStop(Hold *h) { if (h->holdOn) cg_clear_timeout(h->holdT); h->holdOn = 0; h->pidOn = 0; }
static void M_holdTick(Hold *h) {
  if (!h->pidOn) return;
  M_setBpmN(M_bpm + h->delta, 0);
  h->holdT = cg_timeout(h == &M_hold[0] ? 0x21000 : 0x21001, hold_interval(cg_wallclock() - h->holdStart));
  h->holdOn = 1;
}
static int M_holdDown(int ev, Hold *h) {
  if ((int)cg_ev_num(ev, 1) == 1 && cg_ev_num(ev, 2) != 0) return 0;
  int prev = cg_ev_num(ev, 9) ? 1 : 0;
  if ((int)cg_ev_num(ev, 1) == 1 && cg_ev_num(ev, 2) != 0) return 0;
  M_holdStop(h);
  h->pid = (int)cg_ev_num(ev, 0); h->pidOn = 1; h->holdStart = cg_wallclock();
  cg_capture(h->el, h->pid, 0);
  M_clearTaps();
  M_setBpmN(M_bpm + h->delta, 0);
  h->holdT = cg_timeout(h == &M_hold[0] ? 0x21000 : 0x21001, 350);
  h->holdOn = 1;
  (void)prev;
  return 1;
}
static int M_minusDown(int ev) {
  if (M_hold[0].pidOn && (int)cg_ev_num(ev, 0) != M_hold[0].pid && cg_ev_num(ev, 5) == 0) return 0;
  return M_holdDown(ev, &M_hold[0]);
}
static int M_plusDown(int ev) {
  if (M_hold[1].pidOn && (int)cg_ev_num(ev, 0) != M_hold[1].pid && cg_ev_num(ev, 5) == 0) return 0;
  return M_holdDown(ev, &M_hold[1]);
}
static int M_holdEndEv(int ev, Hold *h) {
  if (!h->pidOn || (int)cg_ev_num(ev, 0) == h->pid) M_holdStop(h);
  return 0;
}
static int M_minusEnd(int ev) { return M_holdEndEv(ev, &M_hold[0]); }
static int M_plusEnd(int ev) { return M_holdEndEv(ev, &M_hold[1]); }
static int M_minusLeave(int ev) { if (M_hold[0].pidOn && !cg_has_capture(M_hold[0].el, M_hold[0].pid)) M_holdStop(&M_hold[0]); return 0; }
static int M_plusLeave(int ev) { if (M_hold[1].pidOn && !cg_has_capture(M_hold[1].el, M_hold[1].pid)) M_holdStop(&M_hold[1]); return 0; }
static int M_winUp(int ev) {
  int pid = (int)cg_ev_num(ev, 0);
  for (int i = 0; i < 2; i++) if (M_hold[i].pidOn && pid == M_hold[i].pid) M_holdStop(&M_hold[i]);
  return 0;
}
static int M_blur(int ev) { M_holdStop(&M_hold[0]); M_holdStop(&M_hold[1]); return 0; }
static int M_visHold(int ev) { if (cg_hidden()) { M_holdStop(&M_hold[0]); M_holdStop(&M_hold[1]); } return 0; }
static int M_keyActivate(int ev, int delta) {
  char k[32]; cg_ev_str(ev, 0, k, sizeof k);
  if (streq(k, "Enter") || streq(k, " ") || streq(k, "Spacebar")) { M_clearTaps(); M_setBpmN(M_bpm + delta, 0); return 1; }
  return 0;
}
static int M_minusKey(int ev) { return M_keyActivate(ev, -1); }
static int M_plusKey(int ev) { return M_keyActivate(ev, 1); }
static int M_preventCancel(int ev) { return cg_ev_num(ev, 9) ? 1 : 0; }
static int M_prevent(int ev) { return 1; }

/* slider */
static int M_dragOn = 0, M_dragId = 0;
static int M_bpmFromX(double x) {
  return slider_value(x, cg_rect(M_rangeEl, 0), cg_rect(M_rangeEl, 1), 22, 30, 300);
}
static int M_rangeDown(int ev) {
  if (cg_ev_num(ev, 2) > 0) return 0;
  M_dragOn = 1; M_dragId = (int)cg_ev_num(ev, 0);
  cg_capture(M_rangeEl, M_dragId, 0);
  M_clearTaps();
  M_setBpmN(M_bpmFromX(cg_ev_num(ev, 3)), 0);
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int M_rangeMove(int ev) {
  if (!M_dragOn || (int)cg_ev_num(ev, 0) != M_dragId) return 0;
  M_setBpmN(M_bpmFromX(cg_ev_num(ev, 3)), 0);
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int M_rangeEnd(int ev) { if (M_dragOn && (int)cg_ev_num(ev, 0) == M_dragId) M_dragOn = 0; return 0; }
static int M_blurDrag(int ev) { M_dragOn = 0; M_blur(ev); return 0; }
static int M_visDrag(int ev) { if (cg_hidden()) M_dragOn = 0; M_visHold(ev); return 0; }

static int M_beforeInput(int ev) {
  char d[64]; cg_ev_str(ev, 2, d, sizeof d);
  if (!d[0]) return 0;
  int hasDigit = 0; for (char *p = d; *p; p++) if (*p >= '0' && *p <= '9') hasDigit = 1;
  if (!hasDigit) return 0;
  int sel = cg_sel(M_bpmEl, 1) - cg_sel(M_bpmEl, 0);
  char val[64]; cg_get_value(M_bpmEl, val, sizeof val);
  int vlen = (int)strlen(val); /* digits only expected */
  int dlen = 0; for (char *p = d; *p; p++) if (*p >= '0' && *p <= '9') dlen++;
  if (vlen - sel + dlen > 3 && vlen - sel >= 3) return 1;
  return 0;
}
static int M_input(int ev) {
  char val[64], clean[8];
  cg_get_value(M_bpmEl, val, sizeof val);
  int n = 0;
  for (char *p = val; *p && n < 3; p++) if (*p >= '0' && *p <= '9') clean[n++] = *p;
  clean[n] = 0;
  if (!streq(val, clean)) cg_set_value(M_bpmEl, clean);
  if (!n) return 0;
  int v = (int)cg_parse_int(clean);
  if (v > 300) { cg_set_value(M_bpmEl, "300"); M_setBpmN(300, 0); return 0; }
  if (v >= 30) { M_clearTaps(); M_setBpmN(v, 1); }
  return 0;
}
static void M_commitInput(void) {
  M_clearTaps();
  char val[64]; cg_get_value(M_bpmEl, val, sizeof val);
  double v = cg_parse_int(val);
  if (isnan(v)) v = M_bpm;
  M_bpm = metro_clamp_bpm((int)v);
  char b[16]; snprintf(b, sizeof b, "%d", M_bpm); cg_set_value(M_bpmEl, b);
  M_renderBpm(0); M_save(); M_syncEngine();
}
static int M_commitEv(int ev) { M_commitInput(); return 0; }
static int M_bpmKey(int ev) {
  char k[32]; cg_ev_str(ev, 0, k, sizeof k);
  if (streq(k, "Enter")) { M_commitInput(); cg_blur(M_bpmEl); }
  else if (streq(k, "ArrowUp") || streq(k, "ArrowDown")) {
    M_commitInput(); M_clearTaps(); M_setBpmN(M_bpm + (streq(k, "ArrowUp") ? 1 : -1), 0);
    return 1;
  }
  return 0;
}

/* tap tempo */
static void M_clearTaps(void) { tap_clear(); }
static void M_flashOff(void) { M_flashOn = 0; if (!M_playing) cg_class(M_pulseEl, "on", 0); }
static void M_flashPulse(void) {
  if (M_playing) return;
  cg_class(M_pulseEl, "on", 1);
  if (M_flashOn) cg_clear_timeout(M_flashT);
  M_flashT = cg_timeout(0x22000, 90); M_flashOn = 1;
}
static void M_toneTap(int clicked) {
  M_unlock();
  double now = cg_now();
  int out = 0;
  int r = tap_press(clicked, M_tone, now, &out);
  if (clicked != M_tone) {
    M_tone = clicked; M_renderTone(); M_save(); M_syncEngine();
    if (!M_playing) M_previewClick();
    return;
  }
  if (!M_playing) { M_previewClick(); M_flashPulse(); }
  if (r & 4) M_setBpmN(out, 0);
}
static int M_toneFromEvent(int ev) {
  int t = cg_ev_target(ev);
  int b = cg_closest(t, ".tone");
  if (!b) return -1;
  char s[32]; cg_data_get(b, "tone", s, sizeof s);
  return M_toneId(s);
}
static int M_toneDown(int ev) {
  if ((int)cg_ev_num(ev, 1) == 1 && cg_ev_num(ev, 2) != 0) return 0;
  if (cg_ev_num(ev, 5) == 0) return 0;
  int c = M_toneFromEvent(ev);
  if (c >= 0) M_toneTap(c);
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int M_toneClick(int ev) {
  if (cg_ev_num(ev, 6) != 0) return 0;
  int c = M_toneFromEvent(ev);
  if (c >= 0) M_toneTap(c);
  return 0;
}

static int M_docKey(int ev) {
  char k[32], code[32];
  cg_ev_str(ev, 0, k, sizeof k);
  cg_ev_str(ev, 1, code, sizeof code);
  int active = cg_active();
  if (streq(code, "Space") || streq(k, " ")) {
    if (active && cg_same(active, M_bpmEl)) return 0;
    if (active && cg_tag_is(active, "BUTTON") && !cg_same(active, M_toggleEl)) return 0;
    if (active && cg_tag_is(active, "INPUT")) return 0;
    if (!cg_ev_num(ev, 7)) M_toggle();
    return 1;
  } else if ((streq(k, "ArrowUp") || streq(k, "ArrowRight")) && !(active && cg_same(active, M_bpmEl))) { M_clearTaps(); M_setBpmN(M_bpm + 1, 0); }
  else if ((streq(k, "ArrowDown") || streq(k, "ArrowLeft")) && !(active && cg_same(active, M_bpmEl))) { M_clearTaps(); M_setBpmN(M_bpm - 1, 0); }
  return 0;
}
static int M_gestureUnlock(int ev) { M_unlock(); return 0; }
static int M_pageshow(int ev) {
  if (cg_has_session()) cg_session_set("playback");
  if (M_ctx && cg_ctx_state(M_ctx) == 4) M_ctx = 0;
  return 0;
}
static int M_visibility(int ev) {
  if (cg_hidden()) { if (!M_playing && M_ctx) M_audioStale = 1; return 0; }
  if (cg_has_session()) cg_session_set("playback");
  if (M_playing && M_ctx && cg_ctx_state(M_ctx) == 3) { M_audioStale = 1; M_stop(); }
  if (M_playing && M_ctx && cg_ctx_state(M_ctx) != 1 && cg_ctx_state(M_ctx) != 4) cg_ctx_resume(M_ctx);
  return 0;
}
static int M_leave(int ev) { if (M_playing) M_stop(); return 0; }

static const char *M_MARK_NAME[10] = {"Grave","Largo","Lento","Adagio","Andante","Moderato","Allegro","Vivace","Presto","Prestissimo"};
static const int M_MARK_LO[10] = {30,40,60,66,76,108,120,156,176,200};
static const int M_MARK_HI[10] = {39,59,65,75,107,119,155,175,199,300};
static const int M_MARK_BPM[10] = {36,50,62,70,90,112,132,164,184,220};
static const char *M_MARK_EN[10] = {"Solemn, very slow","Broad, very slow","Slowly","Slow, at ease","Walking pace","Moderate","Fast, bright","Lively, brisk","Very fast","As fast as possible"};
static int M_markBtns[10];
static int M_tempoLive, M_tempoMeaning;

static void M_upper(const char *in, char *out, int n) {
  int i = 0;
  for (; in[i] && i < n - 1; i++) { char c = in[i]; if (c >= 'a' && c <= 'z') c -= 32; out[i] = c; }
  out[i] = 0;
}
static void M_renderMarks(void) {
  if (!M_tempoLive) return;
  int ai = metro_mark_index(M_bpm);
  char up[64], en[64], buf[160];
  M_upper(M_MARK_NAME[ai], up, sizeof up);
  snprintf(buf, sizeof buf, "%s // %d\xe2\x80\x93%d BPM", up, M_MARK_LO[ai], M_MARK_HI[ai]);
  cg_set_text(M_tempoLive, buf);
  for (int i = 0; i < 10; i++) {
    cg_class(M_markBtns[i], "active", i == ai ? 2 : 3);
    cg_set_attr(M_markBtns[i], "aria-pressed", i == ai ? "true" : "false");
  }
  M_upper(M_MARK_EN[ai], en, sizeof en);
  snprintf(buf, sizeof buf, "%s \xc2\xb7 %s", up, en);
  cg_set_text(M_tempoMeaning, buf);
}
static int M_markDown(int ev) {
  if ((int)cg_ev_num(ev, 1) == 1 && cg_ev_num(ev, 2) != 0) return 0;
  int t = cg_closest(cg_ev_target(ev), ".tmark");
  if (t) {
    char b[16]; cg_data_get(t, "idx", b, sizeof b);
    int i = (int)cg_parse_int(b);
    if (i >= 0 && i < 10) { M_clearTaps(); M_setBpmN(M_MARK_BPM[i], 0); M_renderMarks(); }
  }
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int M_markKey(int ev) {
  char k[32]; cg_ev_str(ev, 0, k, sizeof k);
  if (streq(k, "Enter") || streq(k, " ") || streq(k, "Spacebar")) {
    if (!cg_ev_num(ev, 7)) {
      int t = cg_closest(cg_ev_target(ev), ".tmark");
      if (t) {
        char b[16]; cg_data_get(t, "idx", b, sizeof b);
        int i = (int)cg_parse_int(b);
        if (i >= 0 && i < 10) { M_clearTaps(); M_setBpmN(M_MARK_BPM[i], 0); M_renderMarks(); }
      }
    }
    return 1;
  }
  return 0;
}

static void metro_mount(void) {
  M_offN = 0;
  M_bpmEl = cg_by_id("bpm"); M_rangeEl = cg_by_id("range"); M_toggleEl = cg_by_id("toggle"); M_pulseEl = cg_by_id("pulse");
  M_minusEl = cg_by_id("minus"); M_plusEl = cg_by_id("plus");
  int list = cg_qsa(0, ".tone");
  M_toneN = cg_len(list); if (M_toneN > 8) M_toneN = 8;
  for (int i = 0; i < M_toneN; i++) M_toneEls[i] = cg_item(list, i);
  M_bpm = 80; M_tone = 0; M_playing = 0;
  char b[64];
  if (cg_store_get(0, "capybara.metronome.bpm", b, sizeof b) >= 0) {
    double sb = cg_parse_int(b);
    if (sb >= 30 && sb <= 300) M_bpm = (int)sb;
  }
  if (cg_store_get(0, "capybara.metronome.tone", b, sizeof b) >= 0) {
    int t = M_toneId(b); if (t >= 0) M_tone = t;
  }
  M_hold[0].el = M_minusEl; M_hold[0].delta = -1; M_hold[0].holdOn = 0; M_hold[0].pidOn = 0;
  M_hold[1].el = M_plusEl; M_hold[1].delta = 1; M_hold[1].holdOn = 0; M_hold[1].pidOn = 0;
  M_dragOn = 0;

  M_on(M_toggleEl, "click", M_toggleClick, 0, 0, 0);
  M_on(M_minusEl, "pointerdown", M_minusDown, 0, 0, 0);
  M_on(M_plusEl, "pointerdown", M_plusDown, 0, 0, 0);
  const char *ends[3] = {"pointerup", "pointercancel", "lostpointercapture"};
  for (int i = 0; i < 3; i++) { M_on(M_minusEl, ends[i], M_minusEnd, 0, 0, 0); M_on(M_plusEl, ends[i], M_plusEnd, 0, 0, 0); }
  M_on(M_minusEl, "pointerleave", M_minusLeave, 0, 0, 0);
  M_on(M_plusEl, "pointerleave", M_plusLeave, 0, 0, 0);
  M_on(WIN, "blur", M_blurDrag, 0, 0, 0);
  M_on(WIN, "pointerup", M_winUp, 0, 0, 0);
  M_on(WIN, "pointercancel", M_winUp, 0, 0, 0);
  M_on(DOC, "visibilitychange", M_visDrag, 0, 0, 0);
  M_on(M_minusEl, "keydown", M_minusKey, 0, 0, 0);
  M_on(M_plusEl, "keydown", M_plusKey, 0, 0, 0);
  M_on(M_minusEl, "contextmenu", M_prevent, 0, 0, 0);
  M_on(M_plusEl, "contextmenu", M_prevent, 0, 0, 0);
  M_on(M_minusEl, "mousedown", M_preventCancel, 0, 0, 1);
  M_on(M_minusEl, "touchstart", M_preventCancel, 0, 0, 1);
  M_on(M_plusEl, "mousedown", M_preventCancel, 0, 0, 1);
  M_on(M_plusEl, "touchstart", M_preventCancel, 0, 0, 1);

  M_on(M_rangeEl, "pointerdown", M_rangeDown, 0, 0, 0);
  M_on(M_rangeEl, "pointermove", M_rangeMove, 0, 0, 0);
  M_on(M_rangeEl, "pointerup", M_rangeEnd, 0, 0, 0);
  M_on(M_rangeEl, "pointercancel", M_rangeEnd, 0, 0, 0);
  M_on(M_rangeEl, "lostpointercapture", M_rangeEnd, 0, 0, 0);
  M_on(WIN, "pointerup", M_rangeEnd, 0, 0, 0);
  M_on(WIN, "pointercancel", M_rangeEnd, 0, 0, 0);
  M_on(M_rangeEl, "mousedown", M_preventCancel, 0, 0, 1);
  M_on(M_rangeEl, "touchstart", M_preventCancel, 0, 0, 1);
  M_on(M_rangeEl, "contextmenu", M_prevent, 0, 0, 0);

  M_on(M_bpmEl, "beforeinput", M_beforeInput, 0, 0, 0);
  M_on(M_bpmEl, "input", M_input, 0, 0, 0);
  M_on(M_bpmEl, "change", M_commitEv, 0, 0, 0);
  M_on(M_bpmEl, "blur", M_commitEv, 0, 0, 0);
  M_on(M_bpmEl, "keydown", M_bpmKey, 0, 0, 0);

  for (int i = 0; i < M_toneN; i++) {
    M_on(M_toneEls[i], "pointerdown", M_toneDown, 0, 0, 0);
    M_on(M_toneEls[i], "click", M_toneClick, 0, 0, 0);
    M_on(M_toneEls[i], "contextmenu", M_prevent, 0, 0, 0);
  }
  M_on(DOC, "keydown", M_docKey, 0, 0, 0);
  M_on(DOC, "touchstart", M_gestureUnlock, 1, 1, 0);
  M_on(DOC, "pointerdown", M_gestureUnlock, 1, 1, 0);
  M_on(DOC, "mousedown", M_gestureUnlock, 1, 1, 0);
  M_on(DOC, "keydown", M_gestureUnlock, 1, 1, 0);
  M_on(WIN, "pageshow", M_pageshow, 0, 0, 0);
  M_on(DOC, "visibilitychange", M_visibility, 0, 0, 0);
  M_on(WIN, "pagehide", M_leave, 0, 0, 0);
  M_on(WIN, "beforeunload", M_leave, 0, 0, 0);

  M_tempoLive = cg_by_id("tempoLive"); M_tempoMeaning = cg_by_id("tempoMeaning");
  int grid = cg_by_id("tempoGrid");
  for (int i = 0; i < 10; i++) {
    int btn = cg_create("button");
    cg_set_attr(btn, "type", "button"); cg_set_attr(btn, "class", "sq tmark");
    char ib[8]; snprintf(ib, sizeof ib, "%d", i); cg_data_set(btn, "idx", ib);
    cg_set_html(btn, "<span class=\"nm\"></span><span class=\"rg\"></span><span class=\"en\"></span>");
    char up[64], rg[32], lab[128];
    M_upper(M_MARK_NAME[i], up, sizeof up);
    cg_set_text(cg_qs(btn, ".nm"), up);
    snprintf(rg, sizeof rg, "%d\xe2\x80\x93%d", M_MARK_LO[i], M_MARK_HI[i]);
    cg_set_text(cg_qs(btn, ".rg"), rg);
    cg_set_text(cg_qs(btn, ".en"), M_MARK_EN[i]);
    snprintf(lab, sizeof lab, "%s, %d to %d BPM, set %d BPM", M_MARK_NAME[i], M_MARK_LO[i], M_MARK_HI[i], M_MARK_BPM[i]);
    cg_set_attr(btn, "aria-label", lab);
    cg_append(grid, btn);
    M_markBtns[i] = btn;
    M_on(btn, "pointerdown", M_markDown, 0, 0, 0);
    M_on(btn, "keydown", M_markKey, 0, 0, 0);
    M_on(btn, "contextmenu", M_prevent, 0, 0, 0);
  }
  if (cg_ms_available()) { for (int k = 0; k < 3; k++) cg_ms_set_handler(k); }
  M_renderBpm(0); M_renderTone(); M_renderMarks();
  M_mounted = 1; M_swapOn = 1;
}
static void metro_unmount(void) {
  if (M_playing) M_stop();
  M_stopLoop();
  if (M_flashOn) { cg_clear_timeout(M_flashT); M_flashOn = 0; }
  M_holdStop(&M_hold[0]); M_holdStop(&M_hold[1]);
  M_swapOn = 0;
  for (int i = 0; i < M_offN; i++) unlisten(M_off[i]);
  M_offN = 0;
  M_mounted = 0;
}
