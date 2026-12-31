/* ======================= shared audio engine (capy-audio.js) ======================= */
#include "silent_src.h"
static int A_ctx = 0, A_stale = 0, A_mic = 0, A_unlocked = 0, A_srFlip = 0;
static int A_silent = 0;
static int A_sessionTimer = 0, A_sessionTimerOn = 0;
static int A_rebuilding = 0;
static double A_lastOk = -1e9, A_lastFail = -1e9;
static int A_swapL[16], A_swapN = 0;

static int metro_is_playing(void);
static void pages_audio_swap(int newCtx, int oldCtx);

static void A_cancelSessionTimer(void) {
  if (A_sessionTimerOn) { cg_clear_timeout(A_sessionTimer); A_sessionTimerOn = 0; }
}
static void A_setSession(const char *type) {
  if (!streq(type, "ambient")) A_cancelSessionTimer();
  if (cg_has_session()) cg_session_set(type);
}
static void A_closeCtx(int c) {
  if (!c || cg_ctx_state(c) == 4) return;
  cg_ctx_close(c);
}
static void A_resume(int c) {
  if (!c) return;
  int s = cg_ctx_state(c);
  if (s == 1 || s == 4) return;
  cg_ctx_resume(c);
}
static void A_playSilentNudge(void) {
  if (A_silent) {
    cg_audio_prop(A_silent, 7, 0);
    cg_audio_play(A_silent);
  }
}
static void A_sessionRestore(void) {
  A_sessionTimerOn = 0;
  if (A_mic || cg_session_is("play-and-record")) return;
  cg_session_set("playback");
  A_playSilentNudge();
}
static void A_cycleAsync(void) {
  if (!cg_has_session()) return;
  A_cancelSessionTimer();
  cg_session_set("ambient");
  A_sessionTimer = later(A_sessionRestore, 40);
  A_sessionTimerOn = 1;
}
static void A_reclaim(void) { A_cycleAsync(); A_playSilentNudge(); }

static void A_statechange(int id);
static int A_ensure(void) {
  if (!cg_audio_supported()) return 0;
  if (A_ctx && cg_ctx_state(A_ctx) == 4) { A_ctx = 0; A_stale = 1; }
  if (!A_ctx) {
    A_ctx = cg_ctx_new(0);
    if (A_ctx) cg_ctx_watch(A_ctx);
    if (A_ctx) A_stale = 0;
  }
  return A_ctx;
}
static int A_unlock(void) {
  if (A_mic) return A_ctx;
  A_setSession("playback");
  int had = A_ctx && cg_ctx_state(A_ctx) != 4;
  int c = A_ensure();
  if (!c) return 0;
  if (cg_ctx_state(c) == 3) A_stale = 1;
  if (cg_ctx_state(c) != 1) { cg_silent_tick(c); A_resume(c); }
  else if (!A_unlocked || !had) cg_silent_tick(c);
  A_unlocked = 1;
  return c;
}

/* atomic swap-on-running rebuild */
static int A_cand = 0, A_old = 0, A_settled = 1, A_polls = 0, A_settleTimer = 0, A_settleOn = 0;
static void A_notifySwap(int n, int o) {
  pages_audio_swap(n, o);
}
static int A_needsRecovery(void) {
  if (!A_ctx) return 0;
  if (cg_ctx_state(A_ctx) == 4) return 1;
  if (A_stale) return 1;
  return cg_ctx_state(A_ctx) != 1;
}
static void A_settle(void);
static void A_poll(void) {
  if (A_settled) return;
  if (cg_ctx_state(A_cand) == 1) { A_settle(); return; }
  if (++A_polls >= 8) { A_settle(); return; }
  later(A_poll, 50);
}
static void A_settleTimeout(void) { A_settleOn = 0; A_settle(); }
static void A_settle(void) {
  if (A_settled) return;
  A_settled = 1;
  A_rebuilding = 0;
  int cand = A_cand, old = A_old;
  if (cg_ctx_state(cand) == 1) {
    if (A_ctx != old || A_mic) { A_closeCtx(cand); return; }
    A_ctx = cand; cg_ctx_watch(cand);
    cg_silent_tick(cand);
    A_stale = 0;
    A_lastOk = cg_now();
    if (old && old != cand) A_closeCtx(old);
    A_notifySwap(cand, old);
  } else {
    A_closeCtx(cand);
    A_stale = 1;
    A_lastFail = cg_now();
  }
}
static void A_recover(int force) {
  if (A_mic) return;
  if (A_rebuilding) return;
  if (!A_ctx) return;
  if (!force && !A_needsRecovery()) return;
  double now = cg_now();
  if (!force && now - A_lastOk < 400) return;
  if (!force && now - A_lastFail < 250) return;
  if (!cg_audio_supported()) return;
  A_rebuilding = 1;
  int old = A_ctx;
  A_reclaim();
  A_srFlip = !A_srFlip;
  int cand = cg_ctx_new(A_srFlip ? 44100 : 48000);
  if (!cand) cand = cg_ctx_new(0);
  if (!cand) { A_rebuilding = 0; A_stale = 1; A_lastFail = cg_now(); return; }
  A_cand = cand; A_old = old; A_settled = 0;
  if (cg_ctx_state(cand) != 1) cg_ctx_resume_cb(cand, 1);
  A_polls = 0;
  A_poll();
  A_settleTimer = later(A_settleTimeout, 400);
  A_settleOn = 1;
}
static int A_rebuild(void) { A_recover(1); return A_ctx; }
static void A_markStale(void) { A_stale = 1; }
static void A_teardown(void) {
  A_closeCtx(A_ctx);
  A_ctx = 0; A_stale = 0;
  if (!A_mic) A_setSession("auto");
}
static int A_interruptedOrClosed(void) {
  if (!A_ctx) return 0;
  int s = cg_ctx_state(A_ctx);
  return s == 3 || s == 4;
}
static void A_onBackground(void) {
  if (A_mic || metro_is_playing()) return;
  if (A_interruptedOrClosed()) A_stale = 1;
}
static int A_pagehide(int ev) { A_onBackground(); return 0; }
static int A_visibility(int ev) {
  if (cg_hidden()) { A_onBackground(); return 0; }
  if (!A_ctx) return 0;
  if (cg_ctx_state(A_ctx) == 3) A_stale = 1;
  if (!A_mic) A_setSession("playback");
  if (A_unlocked && !A_mic && cg_ctx_state(A_ctx) != 1 && cg_ctx_state(A_ctx) != 4) A_resume(A_ctx);
  return 0;
}
static void A_onReturn(void) {
  if (cg_vis_hidden()) return;
  if (A_mic || metro_is_playing()) return;
  if (A_interruptedOrClosed()) A_stale = 1;
  if (A_unlocked && !A_mic && A_ctx && cg_ctx_state(A_ctx) == 2) A_resume(A_ctx);
}
static int A_pageshow(int ev) { A_onReturn(); return 0; }
static int A_focus(int ev) { A_onReturn(); return 0; }
static int A_gestureRecover(int ev) { A_recover(0); return 0; }

static void A_statechange(int id) {
  if (id == A_ctx && cg_ctx_state(id) == 3) A_stale = 1;
}

static void audio_init(void) {
  A_silent = cg_audio_new(SILENT_AUDIO_SRC);
  if (A_silent) {
    cg_audio_prop(A_silent, 2, 1); cg_audio_attr(A_silent, "playsinline", "");
    cg_audio_prop(A_silent, 0, 1); cg_audio_prop(A_silent, 3, 0); cg_audio_prop(A_silent, 4, 0.01); cg_audio_prop(A_silent, 1, 0);
  }
  listen(WIN, "pagehide", A_pagehide, 0, 0, 0);
  listen(DOC, "visibilitychange", A_visibility, 0, 0, 0);
  listen(WIN, "pageshow", A_pageshow, 0, 0, 0);
  listen(WIN, "focus", A_focus, 0, 0, 0);
  listen(DOC, "touchend", A_gestureRecover, 1, 0, 0);
  listen(DOC, "mouseup", A_gestureRecover, 1, 0, 0);
  listen(DOC, "click", A_gestureRecover, 1, 0, 0);
}
