/* ======================= SPA router (capy-spa.js) ======================= */
static const char *ROUTE_PATHS[4] = {"/", "/metronome/", "/tuner/", "/piano/"};
static const char *ROUTE_PAGE[4] = {"home", "metronome", "tuner", "piano"};
static const char *ROUTE_TITLE[4] = {"Capybara Lover", "Metronome \xc2\xb7 Capybara Lover", "Tuner \xc2\xb7 Capybara Lover", "Piano \xc2\xb7 Capybara Lover"};
static const char *ROUTE_STRIP[4] = {"ONLINE", "METRONOME", "TUNER", "PIANO"};
static const char *ROUTE_NAV[4] = {"/", "/metronome", "/tuner", "/piano"};

static int S_main = 0, S_strip = 0;
static int S_current = 0;
static char *S_cache[4] = {0, 0, 0, 0};
static int S_fetching[4] = {0, 0, 0, 0};
static int S_mounted = -1; /* -1 none, else route id */
static int S_navSeq = 0;
static int S_unmountedEarly = 0;
static int S_homeKeep = 0;

static int route_id_of(const char *p) { return spa_route(p); }

static void normalize_into(const char *p, char *out, int n) {
  int id = spa_route(p);
  if (id >= 0) { snprintf(out, n, "%s", ROUTE_PATHS[id]); return; }
  snprintf(out, n, "%s", p);
  int len = (int)strlen(out);
  if (len >= 10 && streq(out + len - 10, "index.html")) { out[len - 10] = 0; len -= 10; }
  if (len == 0 || out[len - 1] != '/') { if (len < n - 1) { out[len] = '/'; out[len + 1] = 0; } }
}

static void piano_mount(void); static void piano_unmount(void);
static void metro_mount(void); static void metro_unmount(void);
static void tuner_mount(void); static void tuner_unmount(void);

static void mount_route(int route) {
  S_mounted = route;
  if (route == 0) return;
  if (route == 1) metro_mount();
  else if (route == 2) tuner_mount();
  else if (route == 3) piano_mount();
}
static void unmount_route(void) {
  if (S_unmountedEarly) { S_unmountedEarly = 0; S_mounted = -1; return; }
  if (S_mounted == 1) metro_unmount();
  else if (S_mounted == 2) tuner_unmount();
  else if (S_mounted == 3) piano_unmount();
  S_mounted = -1;
}
static void apply_chrome(int route) {
  cg_set_attr(cg_body(), "data-page", ROUTE_PAGE[route]);
  /* document.title */
  cg_set_title(ROUTE_TITLE[route]);
  if (S_strip) cg_set_text(S_strip, ROUTE_STRIP[route]);
  int list = cg_qsa(0, ".nav a");
  int n = cg_len(list);
  for (int i = 0; i < n; i++) {
    int a = cg_item(list, i);
    char href[128], norm[128], navn[128];
    if (cg_get_attr(a, "href", href, sizeof href) < 0) strcpy(href, "/");
    normalize_into(href, norm, sizeof norm);
    int match = 0;
    if (ROUTE_NAV[route]) { normalize_into(ROUTE_NAV[route], navn, sizeof navn); match = streq(norm, navn); }
    if (match) cg_set_attr(a, "aria-current", "page"); else cg_remove_attr(a, "aria-current");
    cg_release(a);
  }
  cg_release(list);
}

static void show_route(int route, const char *html) {
  unmount_route();
  S_main = cg_qs(0, "main");
  if (S_current == 0 && route != 0) {
    S_homeKeep = cg_fragment();
    int c;
    while ((c = cg_first_child(S_main))) { cg_append(S_homeKeep, c); cg_release(c); }
  }
  if (route == 0 && S_homeKeep) {
    int c;
    while ((c = cg_first_child(S_main))) cg_remove_child(S_main, c);
    cg_append(S_main, S_homeKeep);
    S_homeKeep = 0;
  } else {
    cg_set_html(S_main, html ? html : "");
  }
  apply_chrome(route);
  S_current = route;
  mount_route(route);
  cg_scroll_top();
}

/* pending navigation */
static int NAV_seq = 0, NAV_route = 0, NAV_push = 0;
static void nav_complete(int seq, int route, int push, int ok, const char *html) {
  if (!ok) { cg_set_href(ROUTE_PATHS[route]); return; }
  if (seq != S_navSeq) return;
  if (push) cg_push_state(ROUTE_PATHS[route]);
  show_route(route, html);
}

/* fetch callbacks: cb = route, or 100+seq encoded */
static int F_seq[64], F_route[64], F_push[64], F_kind[64], F_n = 0;

static void fetch_route(int route, int kind, int seq, int push) {
  if (S_cache[route]) {
    if (kind == 1) nav_complete(seq, route, push, 1, S_cache[route]);
    return;
  }
  int id = F_n++;
  if (F_n >= 64) F_n = 0;
  F_route[id] = route; F_kind[id] = kind; F_seq[id] = seq; F_push[id] = push;
  cg_fetch_text(ROUTE_PATHS[route], id);
}

EXPORT void c_fetch_text(int cb, int ok, const char *text) {
  int route = F_route[cb];
  if (!ok) {
    if (F_kind[cb] == 1) nav_complete(F_seq[cb], route, F_push[cb], 0, NULL);
    return;
  }
  int m = cg_parse_main(text);
  if (!m) {
    if (F_kind[cb] == 1) nav_complete(F_seq[cb], route, F_push[cb], 0, NULL);
    return;
  }
  int len = cg_html_len(m) + 1;
  char *buf = (char *)malloc(len + 4);
  cg_get_html(m, buf, len + 4);
  if (!S_cache[route]) S_cache[route] = buf; else free(buf);
  if (F_kind[cb] == 1) nav_complete(F_seq[cb], route, F_push[cb], 1, S_cache[route]);
}

static void navigate(int route, int push) {
  if (route < 0) return;
  if (route == S_current && push) return;
  if (S_mounted >= 0) {
    unmount_route();
    S_unmountedEarly = 1;
    if (A_stale && A_ctx && !A_mic) A_recover(1);
  }
  int seq = ++S_navSeq;
  fetch_route(route, 1, seq, push);
}

static int link_route(int a) {
  if (!a || cg_has_attr(a, "download")) return -1;
  char tgt[64];
  if (cg_get_attr(a, "target", tgt, sizeof tgt) >= 0 && tgt[0] && !streq(tgt, "_self")) return -1;
  char href[512];
  if (cg_get_attr(a, "href", href, sizeof href) < 0) return -1;
  if (!cg_resolve_url(href, NULL, 0, 0)) return -1;
  char path[256];
  if (cg_resolve_url(href, path, sizeof path, 1) < 0) return -1;
  return spa_route(path);
}

static int S_click(int ev) {
  if (cg_ev_num(ev, 10) || cg_ev_num(ev, 2) != 0 || cg_ev_num(ev, 13)) return 0;
  int t = cg_ev_target(ev);
  int a = cg_closest(t, "a[href]");
  int route = link_route(a);
  if (route < 0) return 0;
  if (route == S_current) { A_unlock(); return 1; }
  navigate(route, 1);
  return 1;
}
static int S_warm(int ev) {
  int t = cg_ev_target(ev);
  if (t && cg_closest(t, ".imgbox")) return 0;
  A_unlock();
  return 0;
}
static int S_navclick(int ev) {
  int t = cg_ev_target(ev);
  int a = cg_closest(t, ".nav a[href]");
  if (a) A_unlock();
  return 0;
}
static int S_pop(int ev) {
  char p[256];
  cg_pathname(p, sizeof p);
  int route = spa_route(p);
  if (route < 0) { cg_reload(); return 0; }
  if (route == S_current) return 0;
  navigate(route, 0);
  return 0;
}
static void prefetch_all(void) {
  for (int r = 0; r < 4; r++) if (r != S_current) fetch_route(r, 0, 0, 0);
}
static void prefetch_later(void) { prefetch_all(); }
static int S_load(int ev) { later(prefetch_later, 300); return 0; }
static int S_load_sw(int ev) { cg_sw_register(); return 0; }

static void spa_boot(void) {
  S_main = cg_qs(0, "main");
  S_strip = cg_qs(0, ".netstrip .st");
  char p[256];
  cg_pathname(p, sizeof p);
  int r = spa_route(p);
  S_current = r >= 0 ? r : 0;
  cg_replace_state(ROUTE_PATHS[S_current]);
  int len = cg_html_len(S_main) + 1;
  S_cache[S_current] = (char *)malloc(len + 4);
  cg_get_html(S_main, S_cache[S_current], len + 4);
  apply_chrome(S_current);
  mount_route(S_current);
  if (cg_ready_complete()) later(prefetch_later, 300);
  else listen(WIN, "load", S_load, 0, 0, 0);

  listen(DOC, "click", S_click, 0, 0, 0);
  listen(DOC, "pointerdown", S_warm, 1, 1, 0);
  listen(DOC, "touchstart", S_warm, 1, 1, 0);
  listen(DOC, "mousedown", S_warm, 1, 1, 0);
  listen(DOC, "keydown", S_warm, 1, 1, 0);
  listen(DOC, "click", S_navclick, 1, 1, 0);
  listen(WIN, "popstate", S_pop, 0, 0, 0);
  if (cg_ready_complete()) cg_sw_register();
  else listen(WIN, "load", S_load_sw, 0, 0, 0);
}
