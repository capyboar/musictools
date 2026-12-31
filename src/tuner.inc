/* ======================= tuner (capy-pages.js) ======================= */
static int T_off[64], T_offN = 0;
static void T_on(int t, const char *type, evfn fn, int capture, int passive, int nonpassive) {
  int id = listen(t, type, fn, capture, passive, nonpassive);
  if (T_offN < 64) T_off[T_offN++] = id;
}
static int T_noteEl, T_nameEl, T_octEl, T_needleEl, T_centsEl, T_hzEl, T_msgEl, T_toggleEl;
static int T_refInput, T_refRange, T_refMinus, T_refPlus;
static int T_refA = 440; static int T_toneStale = 0;
static int T_mounted = 0, T_swapOn = 0;
static const char *T_NAMES[12] = {"C","C\xe2\x99\xaf","D","D\xe2\x99\xaf","E","F","F\xe2\x99\xaf","G","G\xe2\x99\xaf","A","A\xe2\x99\xaf","B"};

static void T_renderTones(void);
static void T_retune(void);
static void T_renderRef(int skipInput) {
  char b[32], c[64];
  if (!skipInput) { snprintf(b, sizeof b, "%d", T_refA); cg_set_value(T_refInput, b); }
  snprintf(b, sizeof b, "%d", T_refA); cg_set_attr(T_refRange, "aria-valuenow", b);
  double p = (T_refA - 410) / 70.0;
  cg_fmt_num(p * 100, b, sizeof b); snprintf(c, sizeof c, "%s%%", b);
  cg_style_set(T_refRange, "--p", c);
  cg_fmt_fixed(p, 4, b, sizeof b);
  cg_style_set(T_refRange, "--pn", b);
}
static void T_setRefN(int v, int skipInput) {
  T_refA = ref_clamp(v); T_renderRef(skipInput);
  char b[16]; snprintf(b, sizeof b, "%d", T_refA);
  cg_store_set(0, "capybara.tuner.a4", b);
  tuner_clear_last();
  T_retune();
  T_renderTones();
}

typedef struct { int el, delta, holdT, holdOn, pid, pidOn; double holdStart; } THold;
static THold T_hold[2];
static void T_holdStop(THold *h) { if (h->holdOn) cg_clear_timeout(h->holdT); h->holdOn = 0; h->pidOn = 0; }
static void T_holdTick(THold *h) {
  if (!h->pidOn) return;
  T_setRefN(T_refA + h->delta, 0);
  h->holdT = cg_timeout(h == &T_hold[0] ? 0x23000 : 0x23001, hold_interval(cg_wallclock() - h->holdStart));
  h->holdOn = 1;
}
static int T_holdDown(int ev, THold *h) {
  if ((int)cg_ev_num(ev, 1) == 1 && cg_ev_num(ev, 2) != 0) return 0;
  if (h->pidOn && (int)cg_ev_num(ev, 0) != h->pid && cg_ev_num(ev, 5) == 0) return 0;
  T_holdStop(h);
  h->pid = (int)cg_ev_num(ev, 0); h->pidOn = 1; h->holdStart = cg_wallclock();
  cg_capture(h->el, h->pid, 0);
  T_setRefN(T_refA + h->delta, 0);
  h->holdT = cg_timeout(h == &T_hold[0] ? 0x23000 : 0x23001, 350);
  h->holdOn = 1;
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int T_minusDown(int ev) { return T_holdDown(ev, &T_hold[0]); }
static int T_plusDown(int ev) { return T_holdDown(ev, &T_hold[1]); }
static int T_holdEnd(int ev, THold *h) { if (!h->pidOn || (int)cg_ev_num(ev, 0) == h->pid) T_holdStop(h); return 0; }
static int T_minusEnd(int ev) { return T_holdEnd(ev, &T_hold[0]); }
static int T_plusEnd(int ev) { return T_holdEnd(ev, &T_hold[1]); }
static int T_minusLeave(int ev) { if (T_hold[0].pidOn && !cg_has_capture(T_hold[0].el, T_hold[0].pid)) T_holdStop(&T_hold[0]); return 0; }
static int T_plusLeave(int ev) { if (T_hold[1].pidOn && !cg_has_capture(T_hold[1].el, T_hold[1].pid)) T_holdStop(&T_hold[1]); return 0; }
static int T_winUp(int ev) { int pid = (int)cg_ev_num(ev, 0); for (int i = 0; i < 2; i++) if (T_hold[i].pidOn && pid == T_hold[i].pid) T_holdStop(&T_hold[i]); return 0; }
static int T_blur(int ev) { T_holdStop(&T_hold[0]); T_holdStop(&T_hold[1]); return 0; }
static int T_visHold(int ev) { if (cg_hidden()) { T_holdStop(&T_hold[0]); T_holdStop(&T_hold[1]); } return 0; }
static int T_holdKey(int ev, int delta) {
  char k[32]; cg_ev_str(ev, 0, k, sizeof k);
  if (streq(k, "Enter") || streq(k, " ") || streq(k, "Spacebar")) { T_setRefN(T_refA + delta, 0); return 1; }
  return 0;
}
static int T_minusKey(int ev) { return T_holdKey(ev, -1); }
static int T_plusKey(int ev) { return T_holdKey(ev, 1); }
static int T_preventCancel(int ev) { return cg_ev_num(ev, 9) ? 1 : 0; }
static int T_prevent(int ev) { return 1; }

static int T_dragOn = 0, T_dragId = 0;
static int T_refFromX(double x) { return slider_value(x, cg_rect(T_refRange, 0), cg_rect(T_refRange, 1), 22, 410, 480); }
static int T_rangeDown(int ev) {
  if ((int)cg_ev_num(ev, 1) == 1 && cg_ev_num(ev, 2) != 0) return 0;
  T_dragOn = 1; T_dragId = (int)cg_ev_num(ev, 0);
  cg_capture(T_refRange, T_dragId, 0);
  T_setRefN(T_refFromX(cg_ev_num(ev, 3)), 0);
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int T_rangeMove(int ev) {
  if (!T_dragOn || (int)cg_ev_num(ev, 0) != T_dragId) return 0;
  T_setRefN(T_refFromX(cg_ev_num(ev, 3)), 0);
  return cg_ev_num(ev, 9) ? 1 : 0;
}
static int T_rangeEnd(int ev) { if (T_dragOn && (int)cg_ev_num(ev, 0) == T_dragId) T_dragOn = 0; return 0; }
static int T_blurDrag(int ev) { T_dragOn = 0; T_blur(ev); return 0; }
static int T_visDrag(int ev) { if (cg_hidden()) T_dragOn = 0; T_visHold(ev); return 0; }
static int T_rangeKey(int ev) {
  char k[32]; cg_ev_str(ev, 0, k, sizeof k);
  if (streq(k, "ArrowRight") || streq(k, "ArrowUp")) { T_setRefN(T_refA + 1, 0); return 1; }
  if (streq(k, "ArrowLeft") || streq(k, "ArrowDown")) { T_setRefN(T_refA - 1, 0); return 1; }
  return 0;
}
static int T_beforeInput(int ev) {
  char d[64]; cg_ev_str(ev, 2, d, sizeof d);
  if (!d[0]) return 0;
  int dlen = 0; for (char *p = d; *p; p++) if (*p >= '0' && *p <= '9') dlen++;
  if (!dlen) return 0;
  int sel = cg_sel(T_refInput, 1) - cg_sel(T_refInput, 0);
  char val[64]; cg_get_value(T_refInput, val, sizeof val);
  int vlen = (int)strlen(val);
  if (vlen - sel + dlen > 3 && vlen - sel >= 3) return 1;
  return 0;
}
static int T_input(int ev) {
  char val[64], clean[8];
  cg_get_value(T_refInput, val, sizeof val);
  int n = 0;
  for (char *p = val; *p && n < 3; p++) if (*p >= '0' && *p <= '9') clean[n++] = *p;
  clean[n] = 0;
  if (!streq(val, clean)) cg_set_value(T_refInput, clean);
  if (!n) return 0;
  int v = (int)cg_parse_int(clean);
  if (v > 480) { cg_set_value(T_refInput, "480"); T_setRefN(480, 0); return 0; }
  if (v >= 410) T_setRefN(v, 1);
  return 0;
}
static void T_commit(void) {
  char val[64]; cg_get_value(T_refInput, val, sizeof val);
  double v = cg_parse_int(val);
  if (isnan(v)) v = T_refA;
  T_setRefN(ref_clamp((int)v), 0);
  char b[16]; snprintf(b, sizeof b, "%d", T_refA); cg_set_value(T_refInput, b);
}
static int T_commitEv(int ev) { T_commit(); return 0; }
static int T_refKey(int ev) {
  char k[32]; cg_ev_str(ev, 0, k, sizeof k);
  if (streq(k, "Enter")) { T_commit(); cg_blur(T_refInput); }
  else if (streq(k, "ArrowUp") || streq(k, "ArrowDown")) { T_commit(); T_setRefN(T_refA + (streq(k, "ArrowUp") ? 1 : -1), 0); return 1; }
  return 0;
}

static void T_setMsg(const char *t, int info) {
  cg_set_text(T_msgEl, t ? t : "");
  cg_set_attr(T_msgEl, "class", info ? "msg info" : "msg");
}

static int T_ctx = 0, T_stream = 0, T_source = 0, T_hp = 0, T_analyser = 0, T_bufLen = 0;
static int T_running = 0, T_starting = 0, T_raf = 0, T_rafOn = 0;
static double T_lastDetect = 0, T_lastProcess = 0;
static int T_rafId = 2;

static void T_showIdle(void) {
  cg_set_attr(T_noteEl, "class", "note idle");
  cg_set_text(T_nameEl, "\xe2\x80\x94");
  cg_set_text(T_octEl, "");
  cg_set_attr(T_needleEl, "class", "needle");
  cg_set_text(T_centsEl, "");
  cg_set_attr(T_centsEl, "class", "cents");
  cg_set_text(T_hzEl, "");
  tuner_reset_display();
}
static void T_update(double freq) {
  tuner_update(freq, T_refA);
  int pc = tuner_pc(), oct = tuner_oct();
  cg_set_text(T_nameEl, T_NAMES[pc]);
  char b[32]; snprintf(b, sizeof b, "%d", oct); cg_set_text(T_octEl, b);
  int rc = tuner_cents();
  int intune = tuner_intune();
  cg_set_attr(T_noteEl, "class", intune ? "note intune" : "note");
  cg_set_attr(T_needleEl, "class", intune ? "needle show intune" : "needle show");
  char p[32], css[48];
  cg_fmt_num(tuner_pos(), p, sizeof p);
  snprintf(css, sizeof css, "%s%%", p);
  cg_style_assign(T_needleEl, "left", css);
  snprintf(b, sizeof b, "%s%d\xc2\xa2", rc > 0 ? "+" : "", rc);
  cg_set_text(T_centsEl, b);
  cg_set_attr(T_centsEl, "class", intune ? "cents intune" : "cents");
  cg_fmt_fixed(freq, 1, p, sizeof p);
  snprintf(css, sizeof css, "%s Hz", p);
  cg_set_text(T_hzEl, css);
}
static void T_loop(double ts) {
  if (!T_running) return;
  T_raf = cg_raf(T_rafId); T_rafOn = 1;
  if (ts - T_lastProcess < 40) return;
  T_lastProcess = ts;
  float *buf = yin_input_ptr();
  cg_analyser_read(T_ctx, T_analyser, buf, T_bufLen);
  double level = buf_rms(T_bufLen);
  int tracking = T_lastDetect > 0 && (ts - T_lastDetect <= 1000);
  double gate = tracking ? 0.0012 : 0.003;
  double freq = -1;
  if (level > gate) freq = yin_detect(T_bufLen, cg_ctx_rate(T_ctx), tracking, tuner_last_midi(), tuner_has_last(), T_refA);
  if (freq > 50 && freq < 1400) {
    T_lastDetect = ts;
    T_update(freq);
  } else {
    if (ts - T_lastDetect > 1000) T_showIdle();
  }
}

static void T_stopTone(int closeCtxToo);
static void T_stopMic(int keepMsg);
static int T_micGen = 0;
static int T_gumGen = 0, T_gumRetried = 0;

static void T_gumOk(int sid);
static void T_startMic(void) {
  if (T_starting || T_running) return;
  T_stopTone(1);
  if (!cg_has_gum()) {
    T_setMsg(cg_secure() ? "This browser does not support microphone access." : "Microphone access requires an HTTPS connection.", 0);
    return;
  }
  T_starting = 1;
  A_mic = 1; A_cancelSessionTimer();
  int gen = ++T_micGen;
  if (cg_has_session()) cg_session_set("play-and-record");
  if (T_ctx && cg_ctx_state(T_ctx) != 4) { int oc = T_ctx; T_ctx = 0; cg_ctx_close(oc); }
  T_ctx = cg_ctx_new(0);
  if (T_ctx && cg_ctx_state(T_ctx) != 1) cg_ctx_resume(T_ctx);
  T_setMsg("Enabling microphone\xe2\x80\xa6", 1);
  T_gumGen = gen; T_gumRetried = 0;
  cg_gum(1);
}
static void T_gumFail(int code, const char *msg) {
  if (T_gumGen != T_micGen) return;
  T_starting = 0;
  A_mic = 0;
  if (T_ctx) { int c = T_ctx; T_ctx = 0; if (cg_ctx_state(c) != 4) cg_ctx_close(c); }
  if (cg_has_session()) cg_session_set("playback");
  const char *m;
  char buf[512];
  if (code == 1 || code == 2) m = "Microphone permission denied. Allow microphone access in your browser's site settings and try again.";
  else if (code == 3) m = "No microphone found.";
  else if (code == 4) m = "Microphone is unavailable. It may be in use by another app.";
  else if (code == 5) m = "The microphone does not support the required audio settings.";
  else { snprintf(buf, sizeof buf, "Could not enable microphone: %s", (msg && msg[0]) ? msg : "unknown error"); m = buf; }
  T_setMsg(m, 0);
}
static void T_gumOk(int sid) {
  if (T_gumGen != T_micGen || !T_starting) { cg_stream_stop(sid); return; }
  T_stream = sid;
  if (!T_ctx || cg_ctx_state(T_ctx) == 4) T_ctx = cg_ctx_new(0);
  if (T_ctx && cg_ctx_state(T_ctx) != 1) cg_ctx_resume(T_ctx);
  T_source = cg_stream_source(T_ctx, T_stream);
  T_analyser = cg_node(T_ctx, 6);
  int fft = cg_ctx_rate(T_ctx) > 50000 ? 8192 : 4096;
  cg_analyser_fft(T_ctx, T_analyser, fft);
  T_bufLen = fft;
  T_hp = cg_node(T_ctx, 2);
  cg_set_type(T_ctx, T_hp, "highpass");
  cg_param(T_ctx, T_hp, 1, 0, 45, 0, 0);
  cg_param(T_ctx, T_hp, 2, 0, 0.707, 0, 0);
  cg_connect(T_ctx, T_source, T_hp);
  cg_connect(T_ctx, T_hp, T_analyser);
  T_running = 1; T_starting = 0; T_lastDetect = 0; T_lastProcess = 0;
  cg_set_text(T_toggleEl, "STOP MIC"); cg_class(T_toggleEl, "on", 1); cg_set_attr(T_toggleEl, "aria-pressed", "true");
  T_setMsg("Play or sing a note", 1);
  T_showIdle();
  T_raf = cg_raf(T_rafId); T_rafOn = 1;
}
static void T_releaseStream(void) {
  if (T_source) { cg_disconnect(T_ctx, T_source); T_source = 0; }
  if (T_hp) { cg_disconnect(T_ctx, T_hp); T_hp = 0; }
  if (T_analyser) { cg_disconnect(T_ctx, T_analyser); T_analyser = 0; }
  if (T_stream) { cg_stream_stop(T_stream); T_stream = 0; }
}
static void T_stopMic(int keepMsg) {
  T_micGen++; T_starting = 0;
  T_running = 0;
  if (T_rafOn) cg_caf(T_raf);
  T_rafOn = 0;
  T_releaseStream();
  if (T_ctx) { int c = T_ctx; T_ctx = 0; if (cg_ctx_state(c) != 4) cg_ctx_close(c); }
  A_mic = 0;
  if (cg_has_session()) cg_session_set("playback");
  A_markStale();
  A_resume(A_ctx);
  cg_set_text(T_toggleEl, "ENABLE MIC"); cg_class(T_toggleEl, "on", 0); cg_set_attr(T_toggleEl, "aria-pressed", "false");
  if (!keepMsg) T_setMsg("Tap ENABLE MIC to start", 1);
  T_showIdle();
}
static int T_toggleClick(int ev) { if (T_running) T_stopMic(0); else T_startMic(); return 0; }
static void T_stopAll(void) {
  if (T_running || T_starting || T_stream) T_stopMic(1);
  T_stopTone(1);
  A_mic = 0;
}
static int T_pagehide(int ev) { T_stopAll(); return 0; }
static int T_vis(int ev) {
  if (cg_hidden()) { T_stopMic(0); T_stopTone(1); if (cg_has_session()) cg_session_set("auto"); T_toneStale = 1; }
  return 0;
}
static int T_pageshow(int ev) { if (cg_ev_num(ev, 11)) { T_stopMic(0); T_stopTone(1); } return 0; }

/* reference tones */
static const char *T_TONE_NAME[5] = {"A4", "B\xe2\x99\xad""4", "C4", "E4", "F4"};
static int T_toneBtns[5];
static int T_toneNow;
static int T_toneCtx = 0, T_toneIdx = -1;
static int T_voiceOn = 0, T_voiceOut = 0, T_voiceLp = 0, T_voiceOsc[3];
static int T_fadeOut[8], T_fadeLp[8], T_fadeCtx[8], T_fadeN = 0;

static double T_toneFreq(int i) { return tone_freq(i, T_refA); }
static void T_renderTones(void) {
  if (!T_toneNow) return;
  for (int i = 0; i < 5; i++) cg_set_attr(T_toneBtns[i], "aria-pressed", i == T_toneIdx ? "true" : "false");
  if (T_toneIdx >= 0) {
    char f[32], b[64];
    cg_fmt_fixed(T_toneFreq(T_toneIdx), 1, f, sizeof f);
    snprintf(b, sizeof b, "%s \xc2\xb7 %s Hz", T_TONE_NAME[T_toneIdx], f);
    cg_set_text(T_toneNow, b);
  } else cg_set_text(T_toneNow, "");
}
static void T_ensureToneCtx(void) {
  if (T_toneCtx && cg_ctx_state(T_toneCtx) == 4) T_toneCtx = 0;
  T_toneStale = 0;
  A_unlock();
  T_toneCtx = A_ctx;
}
static void T_startVoice(double freq) {
  int c = T_toneCtx;
  double t = cg_ctx_time(c);
  int out = cg_node(c, 1);
  cg_param(c, out, 0, 1, 0.0001, t, 0);
  cg_param(c, out, 0, 3, 0.32, t + 0.03, 0);
  int lp = cg_node(c, 2);
  cg_set_type(c, lp, "lowpass");
  cg_param(c, lp, 2, 0, 0.5, 0, 0);
  double cut = freq * 6; if (cut > 6000) cut = 6000; if (cut < 900) cut = 900;
  cg_param(c, lp, 1, 1, cut, t, 0);
  cg_connect(c, out, lp); cg_connect(c, lp, cg_dest(c));
  static const double amp[3] = {1.0, 0.28, 0.10};
  for (int k = 0; k < 3; k++) {
    int o = cg_node(c, 3), g = cg_node(c, 1);
    cg_set_type(c, o, "sine");
    cg_param(c, o, 1, 1, freq * (k + 1), t, 0);
    cg_param(c, g, 0, 0, amp[k], 0, 0);
    cg_connect(c, o, g); cg_connect(c, g, out);
    cg_start(c, o, t, 1);
    T_voiceOsc[k] = o;
  }
  T_voiceOut = out; T_voiceLp = lp; T_voiceOn = 1;
}
static void T_fadeVoice(void) {
  if (!T_voiceOn || !T_toneCtx) return;
  int c = T_toneCtx;
  double t = cg_ctx_time(c);
  cg_param(c, T_voiceOut, 0, 5, 0, t, 0);
  double gv = cg_param(c, T_voiceOut, 0, 9, 0, 0, 0);
  if (gv < 0.0001) gv = 0.0001;
  cg_param(c, T_voiceOut, 0, 1, gv, t, 0);
  cg_param(c, T_voiceOut, 0, 3, 0.0001, t + 0.04, 0);
  for (int k = 0; k < 3; k++) cg_stop(c, T_voiceOsc[k], t + 0.06, 1);
  if (T_fadeN < 8) { T_fadeOut[T_fadeN] = T_voiceOut; T_fadeLp[T_fadeN] = T_voiceLp; T_fadeCtx[T_fadeN] = c; T_fadeN++; }
  cg_timeout(0x24000, 120);
  T_voiceOn = 0;
}
static void T_fadeDone(void) {
  for (int i = 0; i < T_fadeN; i++) { cg_disconnect(T_fadeCtx[i], T_fadeOut[i]); cg_disconnect(T_fadeCtx[i], T_fadeLp[i]); }
  T_fadeN = 0;
}
static void T_retune(void) {
  if (!T_voiceOn || !T_toneCtx || T_toneIdx < 0) return;
  double freq = T_toneFreq(T_toneIdx);
  double t = cg_ctx_time(T_toneCtx);
  for (int k = 0; k < 3; k++) cg_param(T_toneCtx, T_voiceOsc[k], 1, 4, freq * (k + 1), t, 0.015);
  double cut = freq * 6; if (cut > 6000) cut = 6000; if (cut < 900) cut = 900;
  cg_param(T_toneCtx, T_voiceLp, 1, 4, cut, t, 0.015);
}
static void T_playTone(int i) {
  if (T_running || T_starting || T_stream) T_stopMic(1);
  if (cg_has_session()) { cg_session_set("auto"); cg_session_set("playback"); }
  if (cg_has_session()) cg_session_set("playback");
  T_ensureToneCtx();
  int had = T_voiceOn;
  if (!T_toneCtx) return;
  T_startVoice(T_toneFreq(i));
  /* startVoice overwrote voice fields; fade old separately */
  (void)had;
  T_toneIdx = i; T_renderTones();
}
static void T_stopTone(int closeCtxToo) {
  int was = T_voiceOn;
  T_voiceOn = 0; T_toneIdx = -1;
  if (was) {
    /* fade using saved nodes: already cleared flag but nodes remain */
    T_voiceOn = 1;
    T_fadeVoice();
  }
  if (closeCtxToo) T_toneCtx = 0;
  T_renderTones();
}
static int T_toneClick(int ev) {
  int t = cg_closest(cg_ev_target(ev), ".rtone");
  if (!t) return 0;
  char b[8]; cg_data_get(t, "idx", b, sizeof b);
  int i = (int)cg_parse_int(b);
  if (i < 0 || i > 4) return 0;
  if (T_toneIdx == i) T_stopTone(0);
  else {
    /* playTone fades previous after starting new: replicate order */
    if (T_running || T_starting || T_stream) T_stopMic(1);
    if (cg_has_session()) { cg_session_set("auto"); cg_session_set("playback"); }
    T_ensureToneCtx();
    if (T_toneCtx) {
      int oldOn = T_voiceOn, oldOut = T_voiceOut, oldLp = T_voiceLp, oldOsc[3];
      for (int k = 0; k < 3; k++) oldOsc[k] = T_voiceOsc[k];
      int oldCtx = T_toneCtx;
      T_startVoice(T_toneFreq(i));
      if (oldOn) {
        double tt = cg_ctx_time(oldCtx);
        cg_param(oldCtx, oldOut, 0, 5, 0, tt, 0);
        double gv = cg_param(oldCtx, oldOut, 0, 9, 0, 0, 0);
        if (gv < 0.0001) gv = 0.0001;
        cg_param(oldCtx, oldOut, 0, 1, gv, tt, 0);
        cg_param(oldCtx, oldOut, 0, 3, 0.0001, tt + 0.04, 0);
        for (int k = 0; k < 3; k++) cg_stop(oldCtx, oldOsc[k], tt + 0.06, 1);
        if (T_fadeN < 8) { T_fadeOut[T_fadeN] = oldOut; T_fadeLp[T_fadeN] = oldLp; T_fadeCtx[T_fadeN] = oldCtx; T_fadeN++; }
        cg_timeout(0x24000, 120);
      }
      T_toneIdx = i; T_renderTones();
    }
  }
  return 0;
}
static void T_swap(int newCtx) {
  if (!newCtx) return;
  int i = T_toneIdx, was = T_voiceOn;
  T_voiceOn = 0; T_toneCtx = newCtx; T_toneStale = 0;
  if (was && i >= 0) { T_startVoice(T_toneFreq(i)); T_toneIdx = i; T_renderTones(); }
}

static void tuner_mount(void) {
  T_offN = 0;
  T_noteEl = cg_by_id("note"); T_nameEl = cg_by_id("noteName"); T_octEl = cg_by_id("noteOct");
  T_needleEl = cg_by_id("needle"); T_centsEl = cg_by_id("cents"); T_hzEl = cg_by_id("hz");
  T_msgEl = cg_by_id("msg"); T_toggleEl = cg_by_id("toggle");
  T_refInput = cg_by_id("refInput"); T_refRange = cg_by_id("refRange");
  T_refMinus = cg_by_id("refMinus"); T_refPlus = cg_by_id("refPlus");
  T_refA = 440;
  char b[32];
  if (cg_store_get(0, "capybara.tuner.a4", b, sizeof b) >= 0) {
    double s = cg_parse_int(b);
    if (s >= 410 && s <= 480) T_refA = (int)s;
  }
  T_hold[0].el = T_refMinus; T_hold[0].delta = -1; T_hold[0].holdOn = 0; T_hold[0].pidOn = 0;
  T_hold[1].el = T_refPlus; T_hold[1].delta = 1; T_hold[1].holdOn = 0; T_hold[1].pidOn = 0;
  T_on(T_refMinus, "pointerdown", T_minusDown, 0, 0, 0);
  T_on(T_refPlus, "pointerdown", T_plusDown, 0, 0, 0);
  const char *ends[3] = {"pointerup", "pointercancel", "lostpointercapture"};
  for (int i = 0; i < 3; i++) { T_on(T_refMinus, ends[i], T_minusEnd, 0, 0, 0); T_on(T_refPlus, ends[i], T_plusEnd, 0, 0, 0); }
  T_on(T_refMinus, "pointerleave", T_minusLeave, 0, 0, 0);
  T_on(T_refPlus, "pointerleave", T_plusLeave, 0, 0, 0);
  T_on(WIN, "blur", T_blurDrag, 0, 0, 0);
  T_on(WIN, "pointerup", T_winUp, 0, 0, 0);
  T_on(WIN, "pointercancel", T_winUp, 0, 0, 0);
  T_on(DOC, "visibilitychange", T_visDrag, 0, 0, 0);
  T_on(T_refMinus, "keydown", T_minusKey, 0, 0, 0);
  T_on(T_refPlus, "keydown", T_plusKey, 0, 0, 0);
  T_on(T_refMinus, "contextmenu", T_prevent, 0, 0, 0);
  T_on(T_refPlus, "contextmenu", T_prevent, 0, 0, 0);
  T_on(T_refMinus, "mousedown", T_preventCancel, 0, 0, 1);
  T_on(T_refMinus, "touchstart", T_preventCancel, 0, 0, 1);
  T_on(T_refPlus, "mousedown", T_preventCancel, 0, 0, 1);
  T_on(T_refPlus, "touchstart", T_preventCancel, 0, 0, 1);

  T_on(T_refRange, "pointerdown", T_rangeDown, 0, 0, 0);
  T_on(T_refRange, "pointermove", T_rangeMove, 0, 0, 0);
  T_on(T_refRange, "pointerup", T_rangeEnd, 0, 0, 0);
  T_on(T_refRange, "pointercancel", T_rangeEnd, 0, 0, 0);
  T_on(T_refRange, "lostpointercapture", T_rangeEnd, 0, 0, 0);
  T_on(WIN, "pointerup", T_rangeEnd, 0, 0, 0);
  T_on(WIN, "pointercancel", T_rangeEnd, 0, 0, 0);
  T_on(T_refRange, "mousedown", T_preventCancel, 0, 0, 1);
  T_on(T_refRange, "touchstart", T_preventCancel, 0, 0, 1);
  T_on(T_refRange, "contextmenu", T_prevent, 0, 0, 0);
  T_on(T_refRange, "keydown", T_rangeKey, 0, 0, 0);
  T_on(T_refInput, "beforeinput", T_beforeInput, 0, 0, 0);
  T_on(T_refInput, "input", T_input, 0, 0, 0);
  T_on(T_refInput, "change", T_commitEv, 0, 0, 0);
  T_on(T_refInput, "blur", T_commitEv, 0, 0, 0);
  T_on(T_refInput, "keydown", T_refKey, 0, 0, 0);
  T_renderRef(0);

  T_on(T_toggleEl, "click", T_toggleClick, 0, 0, 0);
  T_on(WIN, "pagehide", T_pagehide, 0, 0, 0);
  T_on(WIN, "beforeunload", T_pagehide, 0, 0, 0);
  T_on(DOC, "visibilitychange", T_vis, 0, 0, 0);
  T_on(WIN, "pageshow", T_pageshow, 0, 0, 0);

  int grid = cg_by_id("toneGrid");
  T_toneNow = cg_by_id("toneNow");
  for (int i = 0; i < 5; i++) {
    int btn = cg_create("button");
    cg_set_attr(btn, "type", "button"); cg_set_attr(btn, "class", "sq rtone");
    char ib[8]; snprintf(ib, sizeof ib, "%d", i); cg_data_set(btn, "idx", ib);
    int n = cg_create("span"); cg_set_text(n, T_TONE_NAME[i]); cg_append(btn, n);
    cg_set_attr(btn, "aria-pressed", "false");
    char lab[64]; snprintf(lab, sizeof lab, "Play reference tone %s", T_TONE_NAME[i]);
    cg_set_attr(btn, "aria-label", lab);
    cg_append(grid, btn);
    T_toneBtns[i] = btn;
    T_on(btn, "click", T_toneClick, 0, 0, 0);
  }
  T_toneIdx = -1; T_voiceOn = 0;
  T_renderTones();
  T_showIdle();
  T_mounted = 1; T_swapOn = 1;
}
static void tuner_unmount(void) {
  if (T_running || T_starting || T_stream) T_stopMic(1);
  T_stopTone(1);
  A_mic = 0;
  A_markStale();
  if (cg_has_session()) cg_session_set("playback");
  T_holdStop(&T_hold[0]); T_holdStop(&T_hold[1]);
  T_swapOn = 0;
  for (int i = 0; i < T_offN; i++) unlisten(T_off[i]);
  T_offN = 0;
  T_mounted = 0;
}
