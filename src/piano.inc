/* ======================= piano (capy-pages.js) ======================= */
static const int PS_MIDI[29] = {24,27,30,33,36,39,42,45,48,51,54,57,60,63,66,69,72,75,78,81,84,87,90,93,96,99,102,105,108};
static const char *PS_NAME[29] = {"C1","Ds1","Fs1","A1","C2","Ds2","Fs2","A2","C3","Ds3","Fs3","A3","C4","Ds4","Fs4","A4","C5","Ds5","Fs5","A5","C6","Ds6","Fs6","A6","C7","Ds7","Fs7","A7","C8"};
static const char *P_NAMES[12] = {"C","C\xe2\x99\xaf","D","D\xe2\x99\xaf","E","F","F\xe2\x99\xaf","G","G\xe2\x99\xaf","A","A\xe2\x99\xaf","B"};
static const int P_WHITE[7] = {0,2,4,5,7,9,11};
static const char *P_KEYMAP = "awsedftgyhujkolp;'";

/* shared sample cache */
static int PC_raw[128];      /* raw id or 0 */
static int PC_buf[128];      /* decoded buffer handle or 0 */
static int PC_fetched = 0, PC_failed = 0, PC_started = 0;
static double PC_bsr = 0;

typedef struct {
  int used, kind, m, src, out, lp;
  int oscs[4], nosc;
  double start, dur, rel;
  int token, ended, endTimer, endOn;
} Voice;
static Voice PV[64];

typedef struct { int off, el, black; } Key;
static Key P_keys[80];
static int P_nkeys = 0;

static int P_kb, P_readout, P_octLabel, P_octDown, P_octUp, P_susBtn, P_status;
static int P_sustain = 0;
static int P_layout = 1, P_baseOct = 4, P_stacked = 0;
static int P_ctx = 0, P_master = 0, P_noise = 0, P_graphId = 0, P_graphCtx = 0;
static int P_sharedCtx = 0, P_sharedMaster = 0;
static int P_audioStale = 0;
static int P_decodedGraph = -1, P_decoding = 0, P_ready = 0;
static int P_offline = 0;
static int P_tokenSeq = 0;
#define DAMPER_REL 0.28
static int P_held[128], P_sust[128];
static int P_ptrId[32], P_ptrM[32], P_ptrN = 0;
static char P_keyHeldK[32][8];
static int P_keyHeldM[32], P_keyHeldN = 0;
static int P_off[64], P_offN = 0;
static int P_mounted = 0;
static char P_htmlPrev[3][64];
static int P_swapIdx = -1;

static void P_on(int t, const char *type, evfn fn, int capture, int passive, int nonpassive) {
  int id = listen(t, type, fn, capture, passive, nonpassive);
  if (P_offN < 64) P_off[P_offN++] = id;
}

static int P_touchTablet(void) {
  int coarse = cg_mq("(any-pointer: coarse)") || cg_mq("(pointer: coarse)");
  int touch = cg_max_touch() > 1;
  char ua[512];
  cg_ua(ua, sizeof ua);
  int ipad = strstr(ua, "iPad") != NULL || (strstr(ua, "Macintosh") && cg_max_touch() > 1);
  return coarse || touch || ipad;
}
static int P_layoutMode(void) { return piano_layout_mode(cg_inner(0), cg_inner(1), P_touchTablet()); }
static int P_maxOct(void) { return piano_max_oct(P_layoutMode()); }
static int P_baseMidi(void) { return piano_base_midi(P_baseOct); }

static void P_save(void) {
  char b[16];
  snprintf(b, sizeof b, "%d", P_baseOct);
  cg_store_set(0, "capybara.piano.octave.v3", b);
  cg_store_set(0, "capybara.piano.sustain", P_sustain ? "1" : "0");
}

static int P_voiceOf[128]; /* midi -> voice slot+1, 0 none */
static void P_refresh(void);

static void P_buildRow(int row, int from, int to) {
  int semis[40], n = 0;
  for (int s = from; s <= to; s++) {
    int w = 0;
    for (int i = 0; i < 7; i++) if (P_WHITE[i] == s % 12) w = 1;
    if (w) semis[n++] = s;
  }
  double ww = 100.0 / n, bw = ww * 0.6;
  int idxOf[64];
  for (int i = 0; i < 64; i++) idxOf[i] = -1;
  for (int idx = 0; idx < n; idx++) {
    int sm = semis[idx];
    int el = cg_create("div");
    cg_set_attr(el, "class", "key white");
    char b[64];
    cg_fmt_num(idx * ww, b, sizeof b); char css[80]; snprintf(css, sizeof css, "%s%%", b);
    cg_style_assign(el, "left", css);
    cg_fmt_num(ww, b, sizeof b); snprintf(css, sizeof css, "%s%%", b);
    cg_style_assign(el, "width", css);
    snprintf(b, sizeof b, "%d", sm); cg_data_set(el, "off", b);
    if (sm % 12 == 0) { snprintf(b, sizeof b, "C%d", P_baseOct + sm / 12); cg_data_set(el, "cname", b); }
    for (int k = 0; P_KEYMAP[k]; k++) if (k == sm) {
      char lab[2] = {P_KEYMAP[k], 0};
      if (lab[0] >= 'a' && lab[0] <= 'z') lab[0] -= 32;
      cg_data_set(el, "kbd", lab);
    }
    cg_append(row, el);
    idxOf[sm] = idx;
    P_keys[P_nkeys].off = sm; P_keys[P_nkeys].el = el; P_keys[P_nkeys].black = 0; P_nkeys++;
  }
  for (int sm = from; sm < to; sm++) {
    int pc = sm % 12;
    if (!(pc == 1 || pc == 3 || pc == 6 || pc == 8 || pc == 10)) continue;
    int li = idxOf[sm - 1]; if (li < 0) continue;
    int el = cg_create("div");
    cg_set_attr(el, "class", "key black");
    char b[64], css[80];
    cg_fmt_num((li + 1) * ww - bw / 2, b, sizeof b); snprintf(css, sizeof css, "%s%%", b);
    cg_style_assign(el, "left", css);
    cg_fmt_num(bw, b, sizeof b); snprintf(css, sizeof css, "%s%%", b);
    cg_style_assign(el, "width", css);
    snprintf(b, sizeof b, "%d", sm); cg_data_set(el, "off", b);
    for (int k = 0; P_KEYMAP[k]; k++) if (k == sm) {
      char lab[2] = {P_KEYMAP[k], 0};
      if (lab[0] >= 'a' && lab[0] <= 'z') lab[0] -= 32;
      cg_data_set(el, "kbd", lab);
    }
    cg_append(row, el);
    P_keys[P_nkeys].off = sm; P_keys[P_nkeys].el = el; P_keys[P_nkeys].black = 1; P_nkeys++;
  }
}

static void P_build(void) {
  cg_set_html(P_kb, "");
  P_nkeys = 0;
  P_layout = P_layoutMode();
  P_stacked = P_layout == 3;
  cg_class(P_kb, "stacked", P_layout == 3 ? 2 : 3);
  cg_class(P_kb, "duo", P_layout == 2 ? 2 : 3);
  int r1 = cg_create("div"); cg_set_attr(r1, "class", "kb");
  cg_append(P_kb, r1);
  if (P_layout == 3) {
    P_buildRow(r1, 0, 12);
    int r2 = cg_create("div"); cg_set_attr(r2, "class", "kb"); cg_append(P_kb, r2);
    P_buildRow(r2, 12, 24);
    int r3 = cg_create("div"); cg_set_attr(r3, "class", "kb"); cg_append(P_kb, r3);
    P_buildRow(r3, 24, 36);
  } else if (P_layout == 2) {
    P_buildRow(r1, 0, 24);
    int d2 = cg_create("div"); cg_set_attr(d2, "class", "kb"); cg_append(P_kb, d2);
    P_buildRow(d2, 24, 48);
  } else {
    P_buildRow(r1, 0, 24);
  }
  P_refresh();
}

static int P_decodedCount(void) { int n = 0; for (int i = 0; i < 29; i++) if (PC_buf[PS_MIDI[i]]) n++; return n; }
static void P_setStatus(void) {
  if (!P_status) return;
  if (P_ready) cg_set_text(P_status, "GRAND PIANO");
  else if (PC_failed && PC_fetched + PC_failed >= 29) cg_set_text(P_status, "SYNTH");
  else cg_set_text(P_status, "LOADING...");
}

static void P_decodeAll(void);
static int D_cb[256], D_cbN = 0;
static int D_left = 0, D_before = 0, D_pre = 0;
static int D_midi[256];

static void P_decodeAll(void) {
  if (!P_ctx || cg_ctx_state(P_ctx) == 4) {
    if (P_decodedCount() == 29) return;
    if (!P_offline) P_offline = cg_offline_new();
    if (!P_offline) return;
  }
  if (P_decoding) return;
  if (P_ctx && cg_ctx_state(P_ctx) != 4 && P_decodedGraph == P_graphId) return;
  int pending[29], np = 0;
  for (int i = 0; i < 29; i++) { int m = PS_MIDI[i]; if (PC_raw[m] && !PC_buf[m]) pending[np++] = m; }
  if (!np) {
    if (P_decodedCount() == 29) { P_ready = 1; if (P_ctx && cg_ctx_state(P_ctx) != 4) P_decodedGraph = P_graphId; P_setStatus(); }
    return;
  }
  P_decoding = 1;
  int c = (P_ctx && cg_ctx_state(P_ctx) != 4) ? P_ctx : P_offline;
  D_left = np; D_before = P_decodedCount(); D_pre = 0;
  for (int i = 0; i < np; i++) {
    int id = D_cbN++ & 255;
    D_cb[id] = 0; D_midi[id] = pending[i];
    cg_decode(c, PC_raw[pending[i]], id);
  }
}

static int PL_offline = 0, PL_busy = 0, PL_left = 0, PL_before = 0;
static void PL_decodePending(void);

static void decode_done(int cb, int buf) {
  int m = D_midi[cb];
  if (D_pre == 0) {
    if (buf && !PC_buf[m]) PC_buf[m] = buf;
    if (--D_left == 0) {
      P_decoding = 0;
      int n = P_decodedCount();
      if (n == 29) { P_decodedGraph = P_graphId; P_ready = 1; }
      else if (PC_fetched + PC_failed >= 29 && n > 0) P_ready = 1;
      P_setStatus();
      if (n > D_before) P_decodeAll();
    }
  } else {
    if (buf && !PC_buf[m]) PC_buf[m] = buf;
    if (--PL_left == 0) {
      PL_busy = 0;
      if (P_decodedCount() > PL_before) PL_decodePending();
    }
  }
}

static void PL_decodePending(void) {
  if (PL_busy) return;
  if (P_decodedCount() == 29) return;
  if (!PL_offline) PL_offline = cg_offline_new();
  if (!PL_offline) return;
  int pending[29], np = 0;
  for (int i = 0; i < 29; i++) { int m = PS_MIDI[i]; if (PC_raw[m] && !PC_buf[m]) pending[np++] = m; }
  if (!np) return;
  PL_busy = 1;
  PL_left = np; PL_before = P_decodedCount();
  for (int i = 0; i < np; i++) {
    int id = D_cbN++ & 255;
    D_midi[id] = pending[i];
    /* mark preloader */
    cg_decode(PL_offline, PC_raw[pending[i]], id | 0x100);
  }
}

static int F_sample[64];
EXPORT void c_fetch_bytes(int cb, int ok, int rawId) {
  int i = F_sample[cb];
  int m = PS_MIDI[i];
  if (cb >= 32) {
    /* preloader */
    if (!ok) { PC_failed++; return; }
    if (!PC_raw[m]) PC_raw[m] = rawId;
    PC_fetched++;
    PL_decodePending();
    return;
  }
  if (!ok) { PC_failed++; P_setStatus(); return; }
  PC_raw[m] = rawId; PC_fetched++;
  P_decodeAll();
}

static void P_fetchSamples(void) {
  if (PC_started) return;
  PC_started = 1;
  for (int i = 0; i < 29; i++) {
    char url[64];
    snprintf(url, sizeof url, "/piano/samples/%s.mp3", PS_NAME[i]);
    F_sample[i] = i;
    cg_fetch_bytes(url, i);
  }
}
static void PL_startFetch(void) {
  if (PC_started) return;
  PC_started = 1;
  for (int i = 0; i < 29; i++) {
    char url[64];
    snprintf(url, sizeof url, "/piano/samples/%s.mp3", PS_NAME[i]);
    F_sample[32 + i] = i;
    cg_fetch_bytes(url, 32 + i);
  }
}
static void PL_preload(void) { PL_startFetch(); PL_decodePending(); }
static void PL_idle(void) { cg_idle(3000); }
static int PL_load(int ev) { later(PL_idle, 500); return 0; }

static void P_buildGraph(void) {
  P_ctx = A_ensure();
  if (!P_ctx) return;
  if (P_sharedCtx == P_ctx && P_sharedMaster) {
    P_master = P_sharedMaster; P_graphCtx = P_ctx;
  } else {
    P_graphId++;
    int comp = cg_node(P_ctx, 5);
    cg_param(P_ctx, comp, 4, 0, -12, 0, 0);
    cg_param(P_ctx, comp, 5, 0, 18, 0, 0);
    cg_param(P_ctx, comp, 6, 0, 6, 0, 0);
    cg_param(P_ctx, comp, 7, 0, 0.003, 0, 0);
    cg_param(P_ctx, comp, 8, 0, 0.25, 0, 0);
    P_master = cg_node(P_ctx, 1);
    cg_param(P_ctx, P_master, 0, 0, 1.0, 0, 0);
    cg_connect(P_ctx, P_master, comp);
    cg_connect(P_ctx, comp, cg_dest(P_ctx));
    P_sharedCtx = P_ctx; P_sharedMaster = P_master;
    P_graphCtx = P_ctx;
  }
  P_noise = cg_buffer_new(P_ctx, (int)floor(cg_ctx_rate(P_ctx) * 0.08), cg_ctx_rate(P_ctx));
  cg_noise_fill(P_ctx, P_noise);
  for (int i = 0; i < 64; i++) PV[i].used = 0;
  memset(P_voiceOf, 0, sizeof P_voiceOf);
  PC_bsr = cg_ctx_rate(P_ctx);
  if (P_decodedCount() == 29) P_decodedGraph = P_graphId;
  P_decodeAll();
}

static void P_unlock(void) {
  if (P_ctx && cg_ctx_state(P_ctx) == 4) { P_ctx = 0; P_master = 0; P_graphCtx = 0; }
  if (P_ctx && (P_audioStale || cg_ctx_state(P_ctx) == 3 || A_stale)) P_audioStale = 1;
  A_unlock();
  int c = A_ctx;
  if (c && (c != P_ctx || !P_master || P_graphCtx != c)) { P_ctx = c; P_master = 0; P_buildGraph(); }
  P_ctx = c;
  if (P_ctx && cg_ctx_state(P_ctx) == 1) P_audioStale = 0;
}

static void P_swap(int newCtx) {
  if (!newCtx) return;
  for (int i = 0; i < 64; i++) PV[i].used = 0;
  for (int i = 0; i < 128; i++) P_sust[i] = 0;
  P_ctx = newCtx; P_master = 0; P_buildGraph();
  P_audioStale = 0;
  P_refresh();
}

static void P_killVoice(int vi, double rel);
static void P_shiftOct(int d);

static int P_swapOn = 0;

static int P_nearest(int m) {
  int mask = 0;
  for (int i = 0; i < 29; i++) if (PC_buf[PS_MIDI[i]]) mask |= (1 << i);
  return piano_nearest(m, mask);
}
static int P_allocVoice(void) {
  for (int i = 0; i < 64; i++) if (!PV[i].used) { PV[i].used = 1; PV[i].ended = 0; PV[i].endOn = 0; PV[i].endTimer = 0; PV[i].src = 0; PV[i].nosc = 0; return i; }
  return -1;
}
static int P_voiceSample(int m, double t, int sm) {
  int buf = PC_buf[sm];
  double rate = piano_rate(m, sm);
  int src = cg_node(P_ctx, 4);
  cg_src_buffer(P_ctx, src, buf);
  cg_param(P_ctx, src, 3, 0, rate, 0, 0);
  int out = cg_node(P_ctx, 1);
  cg_param(P_ctx, out, 0, 0, 1, 0, 0);
  cg_connect(P_ctx, src, out); cg_connect(P_ctx, out, P_master);
  cg_start(P_ctx, src, t, 1);
  int vi = P_allocVoice();
  if (vi < 0) return -1;
  Voice *v = &PV[vi];
  v->kind = 0; v->m = m; v->src = src; v->out = out; v->oscs[0] = src; v->nosc = 1;
  v->start = t; v->dur = cg_buffer_duration(buf) / rate; v->rel = DAMPER_REL;
  return vi;
}
static int P_voiceFallback(int m, double f, double t) {
  int out = cg_node(P_ctx, 1);
  cg_param(P_ctx, out, 0, 0, 1, 0, 0);
  int lp = cg_node(P_ctx, 2);
  cg_set_type(P_ctx, lp, "lowpass");
  cg_param(P_ctx, lp, 1, 0, piano_fallback_lp(f), 0, 0);
  cg_connect(P_ctx, out, lp); cg_connect(P_ctx, lp, P_master);
  double decay = piano_fallback_decay(m);
  int vi = P_allocVoice();
  if (vi < 0) return -1;
  Voice *v = &PV[vi];
  v->kind = 1; v->m = m; v->src = 0; v->out = out; v->lp = lp; v->nosc = 0;
  static const double mult[3] = {1, 2, 3};
  static const double amp[3] = {0.26, 0.10, 0.04};
  static const char *typ[3] = {"sine", "sine", "triangle"};
  for (int i = 0; i < 3; i++) {
    int g = cg_node(P_ctx, 1);
    cg_connect(P_ctx, g, out);
    cg_param(P_ctx, g, 0, 1, 0.0001, t, 0);
    cg_param(P_ctx, g, 0, 3, amp[i], t + 0.005, 0);
    cg_param(P_ctx, g, 0, 3, 0.0001, t + 0.005 + decay / pow(mult[i], 0.6), 0);
    int o = cg_node(P_ctx, 3);
    cg_set_type(P_ctx, o, typ[i]);
    cg_param(P_ctx, o, 1, 0, f * mult[i], 0, 0);
    cg_connect(P_ctx, o, g);
    cg_start(P_ctx, o, t, 1);
    cg_stop(P_ctx, o, t + decay * 1.6 + 0.2, 1);
    v->oscs[v->nosc++] = o;
  }
  v->start = t; v->dur = decay + 0.3; v->rel = DAMPER_REL;
  return vi;
}

static void P_voiceEnded(int vi) {
  Voice *v = &PV[vi];
  if (!v->used || v->ended) return;
  v->ended = 1;
  if (v->endOn) { cg_clear_timeout(v->endTimer); v->endOn = 0; }
  int m = v->m;
  if (P_voiceOf[m] == vi + 1) P_voiceOf[m] = 0;
  if (P_sust[m] == v->token && !P_held[m]) { P_sust[m] = 0; P_refresh(); }
  v->used = 0;
}

static int P_startVoice(int m) {
  P_unlock();
  if (!P_ctx) return -1;
  double t = cg_ctx_time(P_ctx);
  if (P_voiceOf[m]) P_killVoice(P_voiceOf[m] - 1, 0.03);
  double f = piano_freq(m);
  int sm = P_nearest(m);
  int vi = (sm >= 0) ? P_voiceSample(m, t, sm) : P_voiceFallback(m, f, t);
  if (vi < 0) return -1;
  Voice *v = &PV[vi];
  v->token = ++P_tokenSeq;
  P_voiceOf[m] = vi + 1;
  if (v->src) cg_src_onended(P_ctx, v->src, 3000 + v->token);
  double ms = fmax(0, (v->start + v->dur - cg_ctx_time(P_ctx)) * 1000) + 80;
  v->endTimer = cg_timeout(0x100000 + v->token, ms);
  v->endOn = 1;
  return vi;
}
static void P_killVoice(int vi, double rel) {
  if (!P_ctx) return;
  Voice *v = &PV[vi];
  if (!v->used) return;
  double t = cg_ctx_time(P_ctx);
  cg_param(P_ctx, v->out, 0, 5, 0, t, 0);
  double cur = cg_param(P_ctx, v->out, 0, 9, 0, 0, 0);
  cg_param(P_ctx, v->out, 0, 1, cur, t, 0);
  cg_param(P_ctx, v->out, 0, 4, 0.0001, t, rel / 3);
  for (int i = 0; i < v->nosc; i++) cg_stop(P_ctx, v->oscs[i], t + rel + 0.1, 1);
  if (P_voiceOf[v->m] == vi + 1) P_voiceOf[v->m] = 0;
  if (v->endOn) { cg_clear_timeout(v->endTimer); v->endOn = 0; }
  v->ended = 1;
  v->used = 0;
}

static void P_midiName(int m, char *out, int n) {
  snprintf(out, n, "%s%d", P_NAMES[((m % 12) + 12) % 12], (int)floor(m / 12.0) - 1);
}
static void P_refresh(void) {
  int bm = P_baseMidi();
  for (int i = 0; i < P_nkeys; i++) {
    int m = bm + P_keys[i].off;
    cg_class(P_keys[i].el, "down", (P_held[m] || P_sust[m]) ? 2 : 3);
  }
  char buf[512]; buf[0] = 0;
  int first = 1;
  for (int m = 0; m < 128; m++) if (P_held[m] > 0) {
    char nm[32]; P_midiName(m, nm, sizeof nm);
    if (!first) strcat(buf, "  ");
    strcat(buf, nm); first = 0;
  }
  if (P_readout) cg_set_text(P_readout, buf);
}
static void P_press(int m) {
  if (m < 0 || m > 127) return;
  P_held[m]++;
  if (piano_press(m) == 1) { P_sust[m] = 0; P_startVoice(m); }
  P_refresh();
}
static void P_release(int m) {
  if (m < 0 || m > 127 || !P_held[m]) return;
  P_held[m]--;
  int act = piano_release(m);
  if (P_held[m] <= 0) {
    P_held[m] = 0;
    int vi = P_voiceOf[m] ? P_voiceOf[m] - 1 : -1;
    if (act == 1) {
      if (vi >= 0 && !PV[vi].ended) P_sust[m] = PV[vi].token;
    } else if (act == 2 && vi >= 0) P_killVoice(vi, PV[vi].rel ? PV[vi].rel : DAMPER_REL);
  }
  P_refresh();
}
static void P_setSustain(int on) {
  piano_set_sustain_flag(on ? 1 : 0);
  P_sustain = on;
  if (P_susBtn) cg_set_attr(P_susBtn, "aria-pressed", on ? "true" : "false");
  P_save();
  if (!on) {
    for (int m = 0; m < 128; m++) if (P_sust[m]) {
      if (P_voiceOf[m] && !P_held[m]) P_killVoice(P_voiceOf[m] - 1, 0.15);
    }
    for (int m = 0; m < 128; m++) P_sust[m] = 0;
  }
  P_refresh();
}
static void P_releaseAll(void) {
  for (int m = 0; m < 128; m++) if (P_held[m]) { P_held[m] = 1; piano_force_single(m); P_release(m); }
  P_ptrN = 0;
  P_keyHeldN = 0;
}

static int P_midiFromPoint(double x, double y) {
  int el = cg_element_from_point(x, y);
  while (el && !cg_same(el, P_kb) && !cg_data_has(el, "off")) el = cg_parent(el);
  if (!el || cg_same(el, P_kb) || !cg_data_has(el, "off")) return -1;
  char b[32];
  cg_data_get(el, "off", b, sizeof b);
  return P_baseMidi() + (int)cg_parse_int(b);
}
static int P_ptrFind(int pid) { for (int i = 0; i < P_ptrN; i++) if (P_ptrId[i] == pid) return i; return -1; }
static void P_ptrDel(int i) { for (int k = i; k < P_ptrN - 1; k++) { P_ptrId[k] = P_ptrId[k + 1]; P_ptrM[k] = P_ptrM[k + 1]; } P_ptrN--; }

static int P_pdown(int ev) {
  P_unlock();
  int pid = (int)cg_ev_num(ev, 0);
  int m = P_midiFromPoint(cg_ev_num(ev, 3), cg_ev_num(ev, 4));
  int i = P_ptrFind(pid);
  if (i >= 0) { if (P_ptrM[i] >= 0) P_release(P_ptrM[i]); P_ptrDel(i); }
  if (m < 0) return 1;
  if (P_ptrN < 32) { P_ptrId[P_ptrN] = pid; P_ptrM[P_ptrN] = m; P_ptrN++; }
  P_press(m);
  return 1;
}
static int P_pmove(int ev) {
  int pid = (int)cg_ev_num(ev, 0);
  int i = P_ptrFind(pid);
  if (i < 0) return 0;
  int m = P_midiFromPoint(cg_ev_num(ev, 3), cg_ev_num(ev, 4));
  int prev = P_ptrM[i];
  if (m == prev) return 0;
  if (prev >= 0) P_release(prev);
  P_ptrM[i] = m;
  if (m >= 0) P_press(m);
  return 0;
}
static int P_pend(int ev) {
  int pid = (int)cg_ev_num(ev, 0);
  int i = P_ptrFind(pid);
  if (i < 0) return 0;
  if (P_ptrM[i] >= 0) P_release(P_ptrM[i]);
  P_ptrDel(i);
  return 0;
}
static int P_pleave(int ev) {
  if ((int)cg_ev_num(ev, 1) == 2) return 0;
  return P_pend(ev);
}
static int P_prevent(int ev) { return 1; }
static int P_noLoupe(int ev) { cg_clear_selection(); return 1; }

/* document-level loupe guard (piano inline script / pages copy) */
static int L_ids[32], L_n = 0;
static int L_isPiano(void) {
  int b = cg_body();
  return b && attr_is(b, "data-page", "piano");
}
static int L_inKb(int t) {
  int kb = cg_by_id("kb");
  if (!kb || !t) return 0;
  if (cg_node_type(t) != 1) t = cg_parent(t);
  return t && kb && cg_contains(kb, t);
}
static int L_has(int id) { for (int i = 0; i < L_n; i++) if (L_ids[i] == id) return 1; return 0; }
static void L_del(int id) { for (int i = 0; i < L_n; i++) if (L_ids[i] == id) { for (int k = i; k < L_n - 1; k++) L_ids[k] = L_ids[k + 1]; L_n--; return; } }

static int L_start(int ev) {
  if (!L_isPiano()) { L_n = 0; return 0; }
  int live = cg_ev_touches(ev, 1);
  int nl = cg_len(live);
  for (int i = L_n - 1; i >= 0; i--) {
    int found = 0;
    for (int j = 0; j < nl; j++) if (cg_list_num(live, j) == L_ids[i]) found = 1;
    if (!found) { for (int k = i; k < L_n - 1; k++) L_ids[k] = L_ids[k + 1]; L_n--; }
  }
  int ch = cg_ev_touches(ev, 0);
  int nc = cg_len(ch);
  int hit = 0;
  int tgt = cg_ev_target(ev);
  for (int j = 0; j < nc; j++) {
    int id = cg_list_num(ch, j);
    if (L_inKb(tgt)) { if (!L_has(id) && L_n < 32) L_ids[L_n++] = id; hit = 1; }
  }
  if (hit) { cg_clear_selection(); return 1; }
  return 0;
}
static int L_other(int ev, int end) {
  if (!L_n) return 0;
  int ch = cg_ev_touches(ev, 0);
  int nc = cg_len(ch);
  int hit = 0;
  for (int j = 0; j < nc; j++) if (L_has(cg_list_num(ch, j))) hit = 1;
  int r = 0;
  if (hit && L_isPiano()) { cg_clear_selection(); r = 1; }
  if (end) for (int j = 0; j < nc; j++) L_del(cg_list_num(ch, j));
  return r;
}
static int L_move(int ev) { return L_other(ev, 0); }
static int L_end(int ev) { return L_other(ev, 1); }
static int L_sel(int ev) {
  if (L_isPiano() && L_inKb(cg_ev_target(ev)) && cg_ev_num(ev, 9)) return 1;
  return 0;
}
static int L_installed = 0;
static void loupe_install(void) {
  if (L_installed) return;
  L_installed = 1;
  /* piano/index.html inline script may already have installed the same guard */
  if (EM_ASM_INT({ if (window.__pianoLoupeInline) return 1; window.__pianoLoupeInline = true; return 0; })) return;
  listen(DOC, "touchstart", L_start, 1, 0, 1);
  listen(DOC, "touchmove", L_move, 1, 0, 1);
  listen(DOC, "touchend", L_end, 1, 0, 1);
  listen(DOC, "touchcancel", L_end, 1, 0, 1);
  listen(DOC, "selectstart", L_sel, 1, 0, 0);
  listen(DOC, "contextmenu", L_sel, 1, 0, 0);
}

static const char *PIANO_NOKEYSELECT =
  "body[data-page=\"piano\"] .kb-wrap .kb,body[data-page=\"piano\"] .kb-wrap .key,body[data-page=\"piano\"] .kb-wrap .key *{touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-user-drag:none}"
  "html:has(body[data-page=\"piano\"]){-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}"
  "body[data-page=\"piano\"] .white[data-cname]::after{content:attr(data-cname);display:block;font-size:12px;color:#8a2a36;font-weight:700;pointer-events:none;line-height:1.3}"
  "body[data-page=\"piano\"] .white.down[data-cname]::after{color:#04222a}"
  "body[data-page=\"piano\"] .key[data-kbd]::before{content:attr(data-kbd);display:none;font-size:11px;color:#7a6a6e;pointer-events:none;line-height:1.3}"
  "body[data-page=\"piano\"] .black[data-kbd]::before{color:rgba(255,255,255,.5);font-size:10px}"
  "@media (min-width:700px){body[data-page=\"piano\"] .key[data-kbd]::before{display:block}}";

static void P_lower(char *s) { for (; *s; s++) if (*s >= 'A' && *s <= 'Z') *s += 32; }
static int P_keyFind(const char *k) { for (int i = 0; i < P_keyHeldN; i++) if (streq(P_keyHeldK[i], k)) return i; return -1; }

static int P_keydown(int ev) {
  if (cg_ev_num(ev, 8)) return 0;
  char k[32];
  cg_ev_str(ev, 0, k, sizeof k);
  if (cg_ev_num(ev, 12) == 1) P_lower(k);
  int koff = (strlen(k) == 1) ? piano_keymap((unsigned char)k[0]) : -1;
  if (koff >= 0) {
    int rep = (int)cg_ev_num(ev, 7);
    if (rep || P_keyFind(k) >= 0) return 1;
    int m = P_baseMidi() + koff;
    if (P_keyHeldN < 32) { snprintf(P_keyHeldK[P_keyHeldN], 8, "%s", k); P_keyHeldM[P_keyHeldN] = m; P_keyHeldN++; }
    P_press(m);
    return 1;
  } else if (streq(k, "ArrowLeft") || streq(k, "z")) P_shiftOct(-1);
  else if (streq(k, "ArrowRight") || streq(k, "x")) P_shiftOct(1);
  else if (streq(k, " ")) { if (!cg_ev_num(ev, 7)) P_setSustain(!P_sustain); return 1; }
  return 0;
}
static int P_keyup(int ev) {
  char k[32];
  cg_ev_str(ev, 0, k, sizeof k);
  if (cg_ev_num(ev, 12) == 1) P_lower(k);
  int i = P_keyFind(k);
  if (i >= 0) {
    P_release(P_keyHeldM[i]);
    for (int j = i; j < P_keyHeldN - 1; j++) { strcpy(P_keyHeldK[j], P_keyHeldK[j + 1]); P_keyHeldM[j] = P_keyHeldM[j + 1]; }
    P_keyHeldN--;
  }
  return 0;
}
static void P_renderOct(void) {
  char b[16];
  snprintf(b, sizeof b, "C%d", P_baseOct);
  if (P_octLabel) cg_set_text(P_octLabel, b);
  if (P_octDown) cg_set_disabled(P_octDown, P_baseOct <= 1);
  if (P_octUp) cg_set_disabled(P_octUp, P_baseOct >= P_maxOct());
}
static void P_shiftOct(int d) {
  int n = P_baseOct + d;
  if (n < 1) n = 1;
  if (n > P_maxOct()) n = P_maxOct();
  if (n == P_baseOct) return;
  P_releaseAll();
  P_keyHeldN = 0;
  if (!P_sustain) {
    for (int m = 0; m < 128; m++) if (P_voiceOf[m]) P_killVoice(P_voiceOf[m] - 1, 0.2);
  }
  P_baseOct = n; P_save(); P_renderOct(); P_build();
}
static int P_octDownClick(int ev) { P_shiftOct(-1); return 0; }
static int P_octUpClick(int ev) { P_shiftOct(1); return 0; }
static int P_susClick(int ev) { P_setSustain(!P_sustain); return 0; }
static int P_resize(int ev) {
  if (P_layoutMode() != P_layout) {
    P_releaseAll();
    if (P_baseOct > P_maxOct()) { P_baseOct = P_maxOct(); P_save(); }
    P_renderOct(); P_build();
  }
  return 0;
}
static int P_gestureUnlock(int ev) { P_unlock(); P_decodeAll(); return 0; }
static int P_visibility(int ev) {
  if (cg_hidden()) { if (P_ctx) P_audioStale = 1; return 0; }
  if (cg_has_session()) cg_session_set("playback");
  if (P_ctx && cg_ctx_state(P_ctx) == 3) P_audioStale = 1;
  if (P_ctx && !P_audioStale && cg_ctx_state(P_ctx) != 1 && cg_ctx_state(P_ctx) != 4) cg_ctx_resume(P_ctx);
  P_decodeAll();
  return 0;
}
static int P_pageshow(int ev) {
  if (cg_has_session()) cg_session_set("playback");
  if (P_ctx && cg_ctx_state(P_ctx) == 4) P_ctx = 0;
  return 0;
}
static int P_blur(int ev) { P_releaseAll(); return 0; }
static int P_visRelease(int ev) { if (cg_hidden()) P_releaseAll(); return 0; }
static int P_leave(int ev) {
  P_releaseAll();
  for (int m = 0; m < 128; m++) if (P_voiceOf[m]) P_killVoice(P_voiceOf[m] - 1, 0.02);
  for (int m = 0; m < 128; m++) P_sust[m] = 0;
  return 0;
}
static int P_gesture(int ev) { return 1; }

static void piano_mount(void) {
  P_offN = 0;
  P_ctx = 0; P_master = 0; P_graphCtx = 0; P_graphId = 0; P_audioStale = 0;
  P_decodedGraph = -1; P_ready = 0;
  P_kb = cg_by_id("kb"); P_readout = cg_by_id("readout");
  P_octLabel = cg_by_id("octLabel"); P_octDown = cg_by_id("octDown"); P_octUp = cg_by_id("octUp");
  P_susBtn = cg_by_id("sustain"); P_status = cg_by_id("sndStatus");
  char b[32];
  P_sustain = 0;
  if (cg_store_get(0, "capybara.piano.sustain", b, sizeof b) >= 0 && streq(b, "1")) P_sustain = 1;
  piano_state_reset(); piano_set_sustain_flag(P_sustain ? 1 : 0);
  cg_store_remove(0, "capybara.piano.tone");
  P_layout = P_layoutMode();
  P_baseOct = P_layout == 1 ? 4 : 3;
  if (cg_store_get(0, "capybara.piano.octave.v3", b, sizeof b) >= 0) {
    double so = cg_parse_int(b);
    if (so >= 1 && so <= 6) P_baseOct = (int)so;
  }
  if (P_baseOct > P_maxOct()) P_baseOct = P_maxOct();
  for (int m = 0; m < 128; m++) { P_held[m] = 0; P_sust[m] = 0; }
  P_ptrN = 0; P_keyHeldN = 0;

  P_on(P_kb, "pointerdown", P_pdown, 0, 0, 0);
  P_on(P_kb, "pointermove", P_pmove, 0, 0, 0);
  P_on(WIN, "pointerup", P_pend, 0, 0, 0);
  P_on(WIN, "pointercancel", P_pend, 0, 0, 0);
  P_on(P_kb, "pointerleave", P_pleave, 0, 0, 0);
  P_on(P_kb, "contextmenu", P_prevent, 0, 0, 0);
  P_on(P_kb, "touchstart", P_noLoupe, 0, 0, 1);
  P_on(P_kb, "touchmove", P_noLoupe, 0, 0, 1);
  P_on(P_kb, "selectstart", P_noLoupe, 0, 0, 0);
  P_on(P_kb, "contextmenu", P_noLoupe, 0, 0, 0);
  if (!cg_by_id("piano-nokeyselect")) {
    int st = cg_create("style");
    cg_set_attr(st, "id", "piano-nokeyselect");
    cg_set_text(st, PIANO_NOKEYSELECT);
    cg_append(cg_head(), st);
  }
  P_on(DOC, "keydown", P_keydown, 0, 0, 0);
  P_on(DOC, "keyup", P_keyup, 0, 0, 0);
  P_on(P_octDown, "click", P_octDownClick, 0, 0, 0);
  P_on(P_octUp, "click", P_octUpClick, 0, 0, 0);
  P_on(P_susBtn, "click", P_susClick, 0, 0, 0);
  P_on(WIN, "resize", P_resize, 0, 0, 0);
  P_on(DOC, "touchstart", P_gestureUnlock, 1, 1, 0);
  P_on(DOC, "pointerdown", P_gestureUnlock, 1, 1, 0);
  P_on(DOC, "mousedown", P_gestureUnlock, 1, 1, 0);
  P_on(DOC, "keydown", P_gestureUnlock, 1, 1, 0);
  P_on(DOC, "visibilitychange", P_visibility, 0, 0, 0);
  P_on(WIN, "pageshow", P_pageshow, 0, 0, 0);
  P_on(WIN, "blur", P_blur, 0, 0, 0);
  P_on(DOC, "visibilitychange", P_visRelease, 0, 0, 0);
  P_on(WIN, "pagehide", P_leave, 0, 0, 0);
  P_on(WIN, "beforeunload", P_leave, 0, 0, 0);
  P_on(DOC, "gesturestart", P_gesture, 0, 0, 0);
  loupe_install();
  int de = cg_doc_el();
  cg_style_get(de, "webkitUserSelect", P_htmlPrev[0], 64);
  cg_style_get(de, "userSelect", P_htmlPrev[1], 64);
  cg_style_get(de, "webkitTouchCallout", P_htmlPrev[2], 64);
  cg_style_assign(de, "webkitUserSelect", "none");
  cg_style_assign(de, "userSelect", "none");
  cg_style_assign(de, "webkitTouchCallout", "none");
  P_fetchSamples();
  if (P_susBtn) cg_set_attr(P_susBtn, "aria-pressed", P_sustain ? "true" : "false");
  P_renderOct(); P_build();
  if (P_decodedCount() == 29) P_ready = 1;
  P_setStatus(); P_decodeAll();
  P_swapOn = 1;
  P_mounted = 1;
}
static void piano_unmount(void) {
  P_releaseAll();
  for (int m = 0; m < 128; m++) if (P_voiceOf[m]) P_killVoice(P_voiceOf[m] - 1, 0.02);
  for (int m = 0; m < 128; m++) P_sust[m] = 0;
  P_swapOn = 0;
  for (int i = 0; i < P_offN; i++) unlisten(P_off[i]);
  P_offN = 0;
  int de = cg_doc_el();
  cg_style_assign(de, "webkitUserSelect", P_htmlPrev[0]);
  cg_style_assign(de, "userSelect", P_htmlPrev[1]);
  cg_style_assign(de, "webkitTouchCallout", P_htmlPrev[2]);
  P_mounted = 0;
}
