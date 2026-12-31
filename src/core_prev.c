/* Capybara Lover main site core, written in C and compiled to WebAssembly.
   Ported faithfully from capy-pages.js / capy-spa.js. No libc dependency beyond libm.
   JS glue only forwards browser events and applies the results to the DOM / Web Audio. */
#include <math.h>
#include <stdint.h>

#define EXPORT __attribute__((used, visibility("default")))

/* ======================= metronome: click synthesis ======================= */
#define PEAK 0.42
#define CLICK_MAX 131072
#define LOOP_MAX 262144
static float click_buf[CLICK_MAX];
static int click_len = 0;
static float loop_buf[LOOP_MAX];
static int loop_len = 0;

EXPORT float *capy_click_ptr(void) { return click_buf; }
EXPORT float *capy_loop_ptr(void) { return loop_buf; }
EXPORT int capy_click_len(void) { return click_len; }
EXPORT int capy_loop_len(void) { return loop_len; }

static double raised_cos_attack(double t, double a) { return t >= a ? 1.0 : 0.5 - 0.5 * cos(M_PI * t / a); }
static double raised_cos_release(double t, double dur, double r) {
  double x = dur - t;
  return x >= r ? 1.0 : (x <= 0 ? 0.0 : 0.5 - 0.5 * cos(M_PI * x / r));
}

/* tone: 0 wood, 1 mech, 2 crisp, 3 soft */
EXPORT int metro_synth_click(int tone, double sr) {
  double dur, att;
  if (tone == 3) { dur = 0.24; att = 0.005; }
  else if (tone == 0) { dur = 0.09; att = 0.0025; }
  else { dur = 0.08; att = 0.0015; }
  int n = (int)ceil(sr * dur);
  if (n > CLICK_MAX) n = CLICK_MAX;
  if (n < 2) n = 2;
  double rel = 0.006;
  uint32_t seed = 0x2545F491u;
  double lp = 0;
  for (int i = 0; i < n; i++) {
    double t = i / sr, s = 0;
    if (tone == 0) {
      s = 1.00 * sin(2 * M_PI * 780 * t) * exp(-t / 0.022)
        + 0.34 * sin(2 * M_PI * 1560 * t) * exp(-t / 0.014)
        + 0.12 * sin(2 * M_PI * 2350 * t) * exp(-t / 0.008)
        + 0.10 * sin(2 * M_PI * 3100 * t) * exp(-t / 0.003);
    } else if (tone == 1) {
      seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
      double nz = ((double)seed / 4294967296.0) * 2 - 1;
      lp += 0.55 * (nz - lp);
      s = 0.55 * lp * exp(-t / 0.006)
        + 0.60 * sin(2 * M_PI * 1800 * t) * exp(-t / 0.012)
        + 0.35 * sin(2 * M_PI * 620 * t) * exp(-t / 0.020);
    } else if (tone == 2) {
      s = 0.85 * sin(2 * M_PI * 3200 * t) * exp(-t / 0.014)
        + 0.20 * sin(2 * M_PI * 6400 * t) * exp(-t / 0.006);
    } else {
      s = 1.00 * sin(2 * M_PI * 330 * t) * exp(-t / 0.060)
        + 0.14 * sin(2 * M_PI * 660 * t) * exp(-t / 0.040);
    }
    click_buf[i] = (float)(s * raised_cos_attack(t, att) * raised_cos_release(t, dur, rel));
  }
  click_buf[0] = 0; click_buf[n - 1] = 0;
  /* finishBuffer: remove DC, zero ends, normalize peak to PEAK */
  double mean = 0;
  for (int i = 0; i < n; i++) mean += click_buf[i];
  mean /= n;
  for (int i = 0; i < n; i++) click_buf[i] = (float)(click_buf[i] - mean);
  click_buf[0] = 0; click_buf[n - 1] = 0;
  double pk = 0;
  for (int i = 0; i < n; i++) { double a = fabs(click_buf[i]); if (a > pk) pk = a; }
  if (pk > 0) { double k = PEAK / pk; for (int i = 0; i < n; i++) click_buf[i] = (float)(click_buf[i] * k); }
  click_len = n;
  return n;
}

/* Build the exact 1-beat loop from the click currently in click_buf (JS passes the cached click).
   JS copies the click into click_buf first via the pointer. */
EXPORT void capy_set_click_len(int n) { click_len = n; }
EXPORT int metro_build_loop(double sr, int bpm) {
  int len = (int)floor(sr * 60.0 / bpm + 0.5);
  if (len < 1) len = 1;
  if (len > LOOP_MAX) len = LOOP_MAX;
  for (int i = 0; i < len; i++) loop_buf[i] = 0;
  for (int i = 0; i < click_len; i++) loop_buf[i % len] = (float)(loop_buf[i % len] + click_buf[i]);
  double pk = 0;
  for (int j = 0; j < len; j++) { double a = fabs(loop_buf[j]); if (a > pk) pk = a; }
  if (pk > PEAK) { double k = PEAK / pk; for (int q = 0; q < len; q++) loop_buf[q] = (float)(loop_buf[q] * k); }
  loop_len = len;
  return len;
}

/* ======================= metronome: BPM / tempo / tap ======================= */
#define BPM_MIN 30
#define BPM_MAX 300
EXPORT int metro_clamp_bpm(int v) { return v < BPM_MIN ? BPM_MIN : (v > BPM_MAX ? BPM_MAX : v); }

static const int MARK_HI[10] = {39, 59, 65, 75, 107, 119, 155, 175, 199, 300};
EXPORT int metro_mark_index(int v) {
  for (int i = 0; i < 10; i++) if (v <= MARK_HI[i]) return i;
  return 9;
}
/* hold-repeat interval for +/- buttons */
EXPORT int hold_interval(double elapsed) {
  if (elapsed < 800) return 160;
  if (elapsed < 1500) return 100;
  if (elapsed < 2400) return 55;
  return 28;
}
/* slider position -> value */
EXPORT int slider_value(double x, double left, double width, double thumb, int lo, int hi) {
  double span = width - thumb; if (span < 1) span = 1;
  double p = (x - left - thumb / 2) / span;
  p = p < 0 ? 0 : (p > 1 ? 1 : p);
  return (int)floor(lo + p * (hi - lo) + 0.5);
}

/* loop swap scheduling: returns ms until next beat boundary decision.
   mode: 0 = swap on next beat, 1 = slow tempo prompt fade.
   out_toNext written */
EXPORT double metro_swap_to_next(double now, double start, double period, int *mode) {
  double elapsed = now - start; if (elapsed < 0) elapsed = 0;
  double toNext = period - fmod(elapsed, period);
  if (toNext < 0.012) toNext += period;
  *mode = toNext <= 0.3 ? 0 : 1;
  return toNext;
}
/* pulse: returns 1 if LED on; beat number via out */
EXPORT int metro_pulse(double now, double start, double period, int *beat) {
  double el = now - start;
  if (el < 0) { *beat = 0; return 0; }
  double ph = fmod(el, period);
  double lim = period * 0.5; if (lim > 0.09) lim = 0.09;
  *beat = (int)floor(el / period) + 1;
  return ph < lim ? 1 : 0;
}

/* hidden tap tempo */
static int tap_out;
EXPORT int *tap_out_ptr(void) { return &tap_out; }
static double tap_times[7];
static int tap_n = 0;
static int tap_tone_id = -1;
EXPORT void tap_clear(void) { tap_n = 0; }
/* clicked / current tone ids. returns: bit0 tone changed, bit1 preview+flash (same tone while stopped handled by JS),
   bit2 bpm computed -> *outBpm. */
EXPORT int tap_press(int clicked, int current, double now, int *outBpm) {
  if (clicked != current) { tap_tone_id = clicked; tap_n = 0; tap_times[tap_n++] = now; return 1; }
  if (tap_tone_id == clicked && tap_n > 0 && (now - tap_times[tap_n - 1]) <= 2200) {
    if (tap_n < 7) tap_times[tap_n++] = now;
    else { for (int i = 1; i < 7; i++) tap_times[i - 1] = tap_times[i]; tap_times[6] = now; }
    double avg = (tap_times[tap_n - 1] - tap_times[0]) / (tap_n - 1);
    if (avg > 0) {
      int b = (int)floor(60000.0 / avg + 0.5);
      if (b < BPM_MIN) b = BPM_MIN;
      if (b > BPM_MAX) b = BPM_MAX;
      *outBpm = b;
      return 4;
    }
    return 0;
  }
  tap_tone_id = clicked; tap_n = 0; tap_times[tap_n++] = now;
  return 0;
}

/* ======================= tuner: YIN ======================= */
#define YIN_MAX 4096
static float yin_x[YIN_MAX * 2];
static double yin_buf[YIN_MAX];
EXPORT float *yin_input_ptr(void) { return yin_x; }

EXPORT double yin_detect(int size, double sr, int tracking, double lastMidi, int hasLast, double refA) {
  int half = size >> 1;
  if (half > YIN_MAX) half = YIN_MAX;
  if (size > YIN_MAX * 2) size = YIN_MAX * 2;
  double mean = 0;
  for (int i = 0; i < size; i++) mean += yin_x[i];
  mean /= size;
  if (mean != 0) { for (int i = 0; i < size; i++) yin_x[i] = (float)(yin_x[i] - mean); }
  for (int tau = 0; tau < half; tau++) yin_buf[tau] = 0;
  for (int tau = 1; tau < half; tau++) {
    double sum = 0;
    for (int i = 0; i < half; i++) { double d = (double)yin_x[i] - (double)yin_x[i + tau]; sum += d * d; }
    yin_buf[tau] = sum;
  }
  double running = 0;
  yin_buf[0] = 1;
  for (int tau = 1; tau < half; tau++) { running += yin_buf[tau]; yin_buf[tau] = running > 0 ? yin_buf[tau] * tau / running : 1; }
  double threshold = 0.16;
  int minTau = (int)floor(sr / 1300); if (minTau < 2) minTau = 2;
  int maxTau = (int)ceil(sr / 55); if (maxTau > half - 1) maxTau = half - 1;
  int found = -1;
  for (int tau = minTau; tau <= maxTau; tau++) {
    if (yin_buf[tau] < threshold) {
      while (tau + 1 <= maxTau && yin_buf[tau + 1] < yin_buf[tau]) tau++;
      found = tau; break;
    }
  }
  if (found < 0) {
    int best = minTau;
    for (int tau = minTau; tau <= maxTau; tau++) if (yin_buf[tau] < yin_buf[best]) best = tau;
    double limit = 0.42;
    if (tracking && hasLast && yin_buf[best] < 0.45) {
      double cm = 69 + 12 * log2((sr / best) / refA);
      if (fabs(cm - lastMidi) <= 2) limit = 0.45;
    }
    if (yin_buf[best] < limit) found = best; else return -1;
  }
  double better = found;
  if (found > 0 && found < half - 1) {
    double s0 = yin_buf[found - 1], s1 = yin_buf[found], s2 = yin_buf[found + 1];
    double denom = 2 * (2 * s1 - s2 - s0);
    if (denom != 0) better = found + (s2 - s0) / denom;
  }
  return sr / better;
}

EXPORT double buf_rms(int n) {
  double s = 0;
  for (int i = 0; i < n; i++) s += (double)yin_x[i] * (double)yin_x[i];
  return sqrt(s / n);
}

/* tuner display smoothing state */
static double t_last = 0, t_smooth = 0;
static int t_hasLast = 0, t_hasSmooth = 0, t_disp = 0, t_hasDisp = 0;
EXPORT void tuner_reset_display(void) { t_hasLast = 0; t_hasSmooth = 0; t_hasDisp = 0; }
EXPORT double tuner_last_midi(void) { return t_last; }
EXPORT int tuner_has_last(void) { return t_hasLast; }
EXPORT void tuner_clear_last(void) { t_hasLast = 0; }
/* outputs: nearest midi, rounded cents, intune, needle pos */
static int td_midi, td_cents, td_intune;
static double td_pos;
EXPORT int tuner_update(double freq, double refA) {
  double midiFloat = 69 + 12 * log2(freq / refA);
  if (!t_hasLast || fabs(midiFloat - t_last) > 0.6) t_last = midiFloat;
  else t_last = t_last * 0.7 + midiFloat * 0.3;
  t_hasLast = 1;
  int nearest = (int)floor(t_last + 0.5);
  /* JS Math.round rounds half toward +inf; floor(x+0.5) matches for our ranges */
  if (t_hasDisp && fabs(t_last - t_disp) < 0.6) nearest = t_disp;
  t_disp = nearest; t_hasDisp = 1;
  double cents = (t_last - nearest) * 100;
  if (!t_hasSmooth || fabs(cents - t_smooth) > 15) t_smooth = cents;
  else t_smooth = t_smooth * 0.6 + cents * 0.4;
  t_hasSmooth = 1;
  td_midi = nearest;
  td_cents = (int)floor(t_smooth + 0.5);
  td_intune = fabs(t_smooth) <= 3 ? 1 : 0;
  double p = t_smooth; if (p < -50) p = -50; if (p > 50) p = 50;
  td_pos = 50 + p;
  return nearest;
}
EXPORT int tuner_cents(void) { return td_cents; }
EXPORT int tuner_intune(void) { return td_intune; }
EXPORT double tuner_pos(void) { return td_pos; }
EXPORT int tuner_pc(void) { return ((td_midi % 12) + 12) % 12; }
EXPORT int tuner_oct(void) { return (int)floor(td_midi / 12.0) - 1; }

EXPORT int ref_clamp(int v) { return v < 410 ? 410 : (v > 480 ? 480 : v); }
static const int TONE_MIDI[5] = {69, 70, 60, 64, 65};
EXPORT double tone_freq(int i, double refA) { return refA * pow(2.0, (TONE_MIDI[i] - 69) / 12.0); }

/* ======================= piano ======================= */
static const int PSAMP[29] = {24,27,30,33,36,39,42,45,48,51,54,57,60,63,66,69,72,75,78,81,84,87,90,93,96,99,102,105,108};
/* avail mask bit i => sample i decoded. returns sample midi or -1 */
EXPORT int piano_nearest(int m, int mask) {
  int best = -1; double bd = 1e9;
  for (int i = 0; i < 29; i++) {
    if (!(mask & (1 << i))) continue;
    int d = PSAMP[i] - m; if (d < 0) d = -d;
    if (d < bd) { bd = d; best = PSAMP[i]; }
  }
  return best;
}
EXPORT double piano_rate(int m, int sm) { return pow(2.0, (m - sm) / 12.0); }
EXPORT double piano_freq(int m) { return 440 * pow(2.0, (m - 69) / 12.0); }
EXPORT double piano_fallback_decay(int m) { double d = 5.0 * pow(2.0, -(m - 36) / 22.0); return d < 0.8 ? 0.8 : d; }
EXPORT double piano_fallback_lp(double f) { double v = f * 6; if (v < 600) v = 600; if (v > 9000) v = 9000; return v; }

EXPORT int piano_layout_mode(int w, int h, int touchTablet) {
  if (w < 700) return 3;
  int mn = w < h ? w : h;
  if (mn >= 600 && touchTablet) return 2;
  return 1;
}
EXPORT int piano_max_oct(int mode) { return mode == 3 ? 5 : (mode == 2 ? 4 : 6); }
EXPORT int piano_base_midi(int baseOct) { return 12 * (baseOct + 1); }

/* key map: returns semitone offset or -1 */
EXPORT int piano_keymap(int ch) {
  const char *keys = "awsedftgyhujkolp;'";
  for (int i = 0; keys[i]; i++) if ((unsigned char)keys[i] == ch) return i;
  return -1;
}

/* note state: held counts and sustained flags for midi 0..127 */
static int p_held[128];
static int p_sust[128];
static int p_sustain = 0;
EXPORT void piano_state_reset(void) { for (int i = 0; i < 128; i++) { p_held[i] = 0; p_sust[i] = 0; } }
EXPORT void piano_set_sustain_flag(int on) { p_sustain = on ? 1 : 0; }
EXPORT int piano_get_sustain_flag(void) { return p_sustain; }
EXPORT int piano_held(int m) { return (m >= 0 && m < 128) ? p_held[m] : 0; }
EXPORT int piano_sustained(int m) { return (m >= 0 && m < 128) ? p_sust[m] : 0; }
EXPORT void piano_set_sustained(int m, int tok) { if (m >= 0 && m < 128) p_sust[m] = tok; }
EXPORT void piano_clear_sustained(int m) { if (m >= 0 && m < 128) p_sust[m] = 0; }
EXPORT void piano_clear_all_sustained(void) { for (int i = 0; i < 128; i++) p_sust[i] = 0; }
/* press: returns 1 if a voice should start */
EXPORT int piano_press(int m) {
  if (m < 0 || m > 127) return 0;
  p_held[m]++;
  if (p_held[m] == 1) { p_sust[m] = 0; return 1; }
  return 0;
}
/* release: returns 0 nothing, 1 sustain-keep (caller stores token if voice sounding), 2 kill voice */
EXPORT int piano_release(int m) {
  if (m < 0 || m > 127 || !p_held[m]) return 0;
  p_held[m]--;
  if (p_held[m] <= 0) {
    p_held[m] = 0;
    return p_sustain ? 1 : 2;
  }
  return 0;
}
EXPORT void piano_force_single(int m) { if (m >= 0 && m < 128) p_held[m] = 1; }
EXPORT void piano_clear_held(void) { for (int i = 0; i < 128; i++) p_held[i] = 0; }

/* ======================= SPA routes ======================= */
/* route ids: 0 '/', 1 '/metronome/', 2 '/tuner/', 3 '/piano/', -1 unknown */
/* streq provided by util.h */
EXPORT int spa_route(const char *p) {
  char buf[64]; int n = 0;
  while (p[n] && n < 62) { buf[n] = p[n]; n++; }
  buf[n] = 0;
  /* strip trailing index.html */
  const char *suf = "index.html";
  if (n >= 10 && streq(buf + n - 10, suf)) { n -= 10; buf[n] = 0; }
  if (n == 0 || buf[n - 1] != '/') { buf[n++] = '/'; buf[n] = 0; }
  if (streq(buf, "/")) return 0;
  if (streq(buf, "/metronome/")) return 1;
  if (streq(buf, "/tuner/")) return 2;
  if (streq(buf, "/piano/")) return 3;
  return -1;
}
EXPORT char *spa_path_buf(void);
static char path_buf[64];
EXPORT char *spa_path_buf(void) { return path_buf; }
EXPORT int spa_is_tool(int r) { return r >= 1 && r <= 3; }

