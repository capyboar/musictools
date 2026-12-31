#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "imports.h"
#define EXPORT __attribute__((used, visibility("default")))
#define WIN 1
#define DOC 2

static int streq(const char *a, const char *b) { return strcmp(a, b) == 0; }

/* listener registry: C callback ids dispatched by c_event */
typedef int (*evfn)(int ev);
static evfn EV[4096];
static int EV_listener[4096];
static int evn = 0;
static int listen(int target, const char *type, evfn fn, int capture, int passive, int nonpassive) {
  int id = 1;
  while (id <= evn && EV[id]) id++;
  if (id >= 4096) return 0;
  if (id > evn) evn = id;
  EV[id] = fn;
  EV_listener[id] = cg_on(target, type, id, capture, passive, nonpassive);
  if (!EV_listener[id]) EV[id] = NULL;
  return EV_listener[id];
}
static void unlisten(int listener) {
  if (!listener) return;
  cg_off(listener);
  for (int i = 1; i <= evn; i++) if (EV_listener[i] == listener) { EV[i] = NULL; EV_listener[i] = 0; break; }
}

/* timer registry */
typedef void (*tmfn)(void);
static tmfn TM[256];
static int tmn = 0;
static int later(tmfn fn, double ms) {
  int id = 1;
  while (id <= tmn && TM[id]) id++;
  if (id >= 256) return 0;
  if (id > tmn) tmn = id;
  TM[id] = fn;
  return cg_timeout(id, ms);
}

/* small string helpers */
static void set_text_i(int h, int v) { char b[32]; snprintf(b, sizeof b, "%d", v); cg_set_text(h, b); }
static int attr_is(int h, const char *n, const char *v) {
  char b[256];
  int r = cg_get_attr(h, n, b, sizeof b);
  return r >= 0 && streq(b, v);
}
