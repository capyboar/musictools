/* Capybara Lover main site: all app logic in C (compiled to WebAssembly with Emscripten).
   glue.js only wraps raw browser APIs. */
#include "util.h"

static int WINH = 0, DOCH = 0;
#undef WIN
#undef DOC
#define WIN WINH
#define DOC DOCH

#include "core_prev.c"
#include "audio.inc"
#include "piano.inc"
#include "metro.inc"
#include "tuner.inc"
#include "spa.inc"

static void pages_audio_swap(int newCtx, int oldCtx) {
  (void)oldCtx;
  if (P_swapOn) P_swap(newCtx);
  if (M_swapOn) M_swap(newCtx);
  if (T_swapOn) T_swap(newCtx);
}

EXPORT int c_event(int cb, int ev) {
  if (cb <= 0 || cb > evn) return 0;
  return EV[cb](ev);
}

static int P_findVoiceToken(int token) {
  for (int i = 0; i < 64; i++) if (PV[i].used && !PV[i].ended && PV[i].token == token) return i;
  return -1;
}
EXPORT void c_timeout(int id) {
  if (id >= 0x100000) { int vi = P_findVoiceToken(id - 0x100000); if (vi >= 0) P_voiceEnded(vi); return; }
  if (id >= 0x10000) {
    if (id < 0x10040) { P_voiceEnded(id - 0x10000); return; }
    if (id == 0x20000) { M_pendingFire(); return; }
    if (id == 0x21000) { M_holdTick(&M_hold[0]); return; }
    if (id == 0x21001) { M_holdTick(&M_hold[1]); return; }
    if (id == 0x22000) { M_flashOff(); return; }
    if (id == 0x23000) { T_holdTick(&T_hold[0]); return; }
    if (id == 0x23001) { T_holdTick(&T_hold[1]); return; }
    if (id == 0x24000) { T_fadeDone(); return; }
    return;
  }
  if (id > 0 && id <= tmn && TM[id]) { tmfn f = TM[id]; TM[id] = NULL; f(); }
}

EXPORT void c_raf(int id, double t) {
  if (id == M_pulseId && M_mounted) M_pulseFrame();
  else if (id == T_rafId && T_mounted) T_loop(t);
}
EXPORT void c_idle(void) { PL_preload(); }

EXPORT void c_decoded(int cb, int buf) {
  int pre = cb & 0x100;
  int id = cb & 255;
  int m = D_midi[id];
  if (!pre) {
    if (buf && !PC_buf[m]) PC_buf[m] = buf;
    if (--D_left == 0) {
      P_decoding = 0;
      int n = P_decodedCount();
      if (n == 29) { P_decodedGraph = P_graphId; P_ready = 1; }
      else if (PC_fetched + PC_failed >= 29 && n > 0) P_ready = 1;
      if (P_mounted) P_setStatus();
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

EXPORT void c_ctx_state(int id) {
  A_statechange(id);
  M_metroState(id);
}
EXPORT void c_resume_done(int cb, int id) { (void)cb; if (cg_ctx_state(id) == 1) A_settle(); }

EXPORT void c_src_ended(int cb) {
  if (cb >= 3000) { int vi = P_findVoiceToken(cb - 3000); if (vi >= 0) P_voiceEnded(vi); return; }
  if (cb >= 1000 && cb < 1064) {
    int slot = cb - 1000;
    M_liveSources--;
    int src = M_srcSlot[slot];
    if (src) cg_disconnect(M_ctx, src);
    if (M_srcGain[slot]) cg_disconnect(M_ctx, M_srcGain[slot]);
    M_srcSlot[slot] = 0;
  } else if (cb == 2000) {
    /* preview click ended: disconnect handled by browser node GC; original disconnects source */
  } else if (cb >= 0 && cb < 64) {
    P_voiceEnded(cb);
  }
}

EXPORT void c_gum(int cb, int ok, int a, const char *msg) {
  (void)cb;
  if (ok) { T_gumOk(a); return; }
  if (T_gumGen == T_micGen && !T_gumRetried && a != 1 && a != 2) {
    T_gumRetried = 1;
    if (cg_has_session()) cg_session_set("auto");
    cg_gum(1);
    return;
  }
  T_gumFail(a, msg);
}

EXPORT void c_ms_metro_action(int k) {
  if (!M_mounted) return;
  if (k == 0) { if (!M_playing) M_start(); }
  else { if (M_playing) M_stop(); }
}

/* ---------- debug / test surface (same shape as the previous build) ---------- */
static const char *state_name(int c) {
  if (!c) return "";
  int s = cg_ctx_state(c);
  return s == 1 ? "running" : s == 2 ? "suspended" : s == 3 ? "interrupted" : s == 4 ? "closed" : "unknown";
}
EXPORT int c_dbg_i(int what) {
  switch (what) {
    case 1: return M_bpm;
    case 2: return M_playing;
    case 3: return M_beatCount;
    case 4: return M_liveSources;
    case 5: return M_audioStale;
    case 6: return P_baseOct;
    case 7: return P_sustain;
    case 8: return P_stacked;
    case 9: return P_layout;
    case 10: return P_audioStale;
    case 11: return T_running;
    case 12: return T_starting;
    case 13: return T_refA;
    case 14: return T_toneIdx;
    case 15: return T_voiceOn;
    case 16: return T_toneStale;
    case 17: return PC_fetched;
    case 18: return PC_failed;
    case 19: return P_decodedCount();
    case 20: return P_ready;
    case 21: return S_current;
    case 22: return M_tone;
    case 23: return A_stale;
    case 24: return A_mic;
  }
  return 0;
}
EXPORT double c_dbg_d(int what) {
  switch (what) {
    case 1: return M_ctx ? cg_ctx_rate(M_ctx) : 0;
    case 2: return (T_voiceOn && T_toneCtx) ? cg_param(T_toneCtx, T_voiceOut, 0, 9, 0, 0, 0) : 0;
  }
  return 0;
}
EXPORT const char *c_dbg_s(int what) {
  switch (what) {
    case 1: return M_TONE_NAME[M_tone];
    case 2: return M_ctx ? state_name(M_ctx) : "";
    case 3: return P_ctx ? state_name(P_ctx) : "";
    case 4: return T_ctx ? state_name(T_ctx) : "";
    case 5: return T_toneCtx ? state_name(T_toneCtx) : "";
    case 6: return "loop";
    case 7: return ROUTE_PATHS[S_current];
  }
  return "";
}
EXPORT int c_dbg_list(int what, int *out) {
  int n = 0;
  if (what == 1) { for (int m = 0; m < 128; m++) if (P_held[m] > 0) out[n++] = m; }
  else if (what == 2) { for (int m = 0; m < 128; m++) if (P_voiceOf[m]) out[n++] = m; }
  else if (what == 3) { for (int m = 0; m < 128; m++) if (P_sust[m]) out[n++] = m; }
  return n;
}
EXPORT int c_dbg_voice_kind(int m) {
  if (m < 0 || m > 127 || !P_voiceOf[m]) return -1;
  return PV[P_voiceOf[m] - 1].kind;
}
EXPORT void c_dbg_press(int m) { P_press(m); }
EXPORT void c_dbg_release(int m) { P_release(m); }
EXPORT void c_dbg_sustain(int on) { P_setSustain(on); }
EXPORT int c_dbg_piano_ctx(void) { P_unlock(); return P_ctx; }
EXPORT int c_dbg_metro_ctx(void) { M_unlock(); return M_ctx; }
EXPORT int c_dbg_loop_info(int *loop, double *ls, double *le, int *len, int *bpm, int *tone, int *pending) {
  if (!M_curOn) return 0;
  *loop = 1; *ls = 0; *le = M_cur.period; *len = (int)llround(M_cur.period * (M_ctx ? cg_ctx_rate(M_ctx) : 0));
  *bpm = M_cur.bpm; *tone = M_cur.tone; *pending = M_pending;
  return 1;
}
EXPORT int c_dbg_loop_data(int tone, int bpm, float *out) {
  if (!M_ctx) return 0;
  LoopEnt *L = M_getLoop(tone, bpm);
  cg_buffer_read(L->buf, out, L->len);
  return L->len;
}
EXPORT int c_dbg_click_data(int tone, float *out) {
  if (!M_ctx) return 0;
  int b = M_getClick(tone);
  cg_buffer_read(b, out, M_clickLen[tone]);
  return M_clickLen[tone];
}
EXPORT int c_dbg_stream_live(void) { return T_stream ? cg_stream_live(T_stream) : 0; }
EXPORT int c_dbg_tone_freqs(double *out) {
  if (!T_voiceOn || !T_toneCtx) return 0;
  for (int k = 0; k < 3; k++) out[k] = cg_param(T_toneCtx, T_voiceOsc[k], 1, 9, 0, 0, 0);
  return 3;
}
EXPORT void c_dbg_navigate(const char *r) {
  int id = spa_route(r);
  if (id >= 0) navigate(id, 1);
}
EXPORT float *c_dbg_yin_ptr(void) { return yin_input_ptr(); }
EXPORT double c_dbg_detect(int n, double sr, int tracking) { return yin_detect(n, sr, tracking, tuner_last_midi(), tuner_has_last(), T_refA); }
EXPORT int c_dbg_mounted(int which) {
  if (which == 1) return M_mounted;
  if (which == 2) return T_mounted;
  if (which == 3) return P_mounted;
  return 0;
}

int main(void) {
  WINH = cg_window();
  DOCH = cg_document();
  audio_init();
  /* piano samples load on piano mount, or later through the background preloader */
  if (cg_ready_complete()) later(PL_idle, 500);
  else listen(WIN, "load", PL_load, 0, 0, 0);
  spa_boot();
  cg_debug_install();
  return 0;
}
