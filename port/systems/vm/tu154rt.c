// tu154rt: the tu154 systems runtime core around the patched Lua 5.1.5 (vm\lua51, error path E1, no setjmp).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>
#include <time.h>
#include <sys/stat.h>
#include <dirent.h>
#include <errno.h>
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"
// hooks for the Lua patches 0.1.11: the MSFS module sets this hook: it logs the message, flushes its log file at once and sets L:1:TU154_RT_fatal before the trap
void (*tu154_fatal_hook)(const char *msg) = 0;void tu154_fatal(lua_State *L, const char *msg) {
  (void)L;
  fprintf(stderr, "tu154 FATAL: %s\n", msg);
  fflush(stderr);
  if (tu154_fatal_hook) { void (*h)(const char *) = tu154_fatal_hook; tu154_fatal_hook = 0; h(msg); }
  abort();  // WASM trap: in MSFS the module stops (DevMode WASM Debug shows it)
}
#ifdef TU154_MSFS_PATHS
// MSFS: the shim works with two virtual roots, "/pkg/..." (the add-on package, read-only) and "/work/..." (the add-on's persistent storage).
static char rootPkg[16] = "./", rootWork[16] = "/work/";
static char sepPkg = '/', sepWork = '/';
void tu154_set_roots(const char *pkg, const char *work) {
  size_t n;
  strncpy(rootPkg, pkg, sizeof(rootPkg) - 1);
  strncpy(rootWork, work, sizeof(rootWork) - 1);
  n = strlen(rootPkg); sepPkg = (n && rootPkg[n - 1] == '\\') ? '\\' : '/';
  n = strlen(rootWork); sepWork = (n && rootWork[n - 1] == '\\') ? '\\' : '/';
}
const char *tu154_path(const char *p) {
  static char buf[4][1024];
  static int k = 0;
  char *out, sep = '/';
  const char *prefix = "", *rest;
  size_t j = 0;
  if (!p) return p;
  out = buf[k = (k + 1) & 3];
  if (!strncmp(p, "/pkg/", 5) || !strcmp(p, "/pkg")) { prefix = rootPkg; sep = sepPkg; rest = p[4] ? p + 5 : p + 4; }
  else if (!strncmp(p, "/work/", 6) || !strcmp(p, "/work")) { prefix = rootWork; sep = sepWork; rest = p[5] ? p + 6 : p + 5; }
  else rest = p;
  for (; *prefix && j < sizeof(buf[0]) - 1; prefix++) out[j++] = *prefix;
  for (; *rest && j < sizeof(buf[0]) - 1; rest++) out[j++] = (*rest == '/' || *rest == '\\') ? sep : *rest;
  if (j > 1 && (out[j - 1] == '/' || out[j - 1] == '\\')) j--;  // a root alone: "/work" rather than "/work/"
  out[j] = 0;
  return out;
}
#else
const char *tu154_path(const char *p) {
  static char buf[4][1024];
  static int k = 0;
  char *out;
  size_t i, j = 0;
  if (!p) return p;
  out = buf[k = (k + 1) & 3];
  if (((p[0] >= 'A' && p[0] <= 'Z') || (p[0] >= 'a' && p[0] <= 'z')) && p[1] == ':' && (p[2] == '/' || p[2] == '\\')) {
    out[j++] = '/';
    out[j++] = (char)(p[0] & ~0x20);
    i = 2;
  } else i = 0;
  for (; p[i] && j < sizeof(buf[0]) - 1; i++) out[j++] = (p[i] == '\\') ? '/' : p[i];
  out[j] = 0;
  return out;
}
#endif
static int fs_mkdirs(lua_State *L) {  // mkdirs(path): create path and its parents; true if it is a directory afterwards
  char buf[1024];
  const char *p = tu154_path(luaL_checkstring(L, 1));
  size_t n = strlen(p), i;
  struct stat st;
  if (n == 0 || n >= sizeof(buf)) { lua_pushboolean(L, 0); return 1; }
  memcpy(buf, p, n + 1);
  for (i = 1; i <= n; i++) {
    if (buf[i] == '/' || buf[i] == '\\' || buf[i] == 0) {
      char c = buf[i];
      buf[i] = 0;
      if (stat(buf, &st) != 0) mkdir(buf, 0777);
      buf[i] = c;
    }
  }
  lua_pushboolean(L, stat(buf, &st) == 0 && S_ISDIR(st.st_mode));
  return 1;
}
static int fs_list(lua_State *L) {  // list(path) -> { {name=, type="file"|"directory"}, ... } or nil if not a directory
  char dir[1024], full[1280];
  DIR *d;
  struct dirent *de;
  int i = 0;
  strncpy(dir, tu154_path(luaL_checkstring(L, 1)), sizeof(dir) - 1); dir[sizeof(dir) - 1] = 0;
  d = opendir(dir);
  if (!d) { lua_pushnil(L); lua_pushinteger(L, errno); return 2; }
  lua_newtable(L);
  while ((de = readdir(d)) != NULL) {
    int isdir = de->d_type == DT_DIR;
    if (!strcmp(de->d_name, ".") || !strcmp(de->d_name, "..")) continue;
    if (de->d_type == DT_UNKNOWN) {  // a runtime may not report the type: ask stat
      struct stat st;
      size_t n = strlen(dir);
      snprintf(full, sizeof(full), "%s%s%s", dir, (n && (dir[n - 1] == '/' || dir[n - 1] == '\\')) ? "" : (strchr(dir, '\\') ? "\\" : "/"), de->d_name);
      isdir = stat(full, &st) == 0 && S_ISDIR(st.st_mode);
    }
    lua_createtable(L, 0, 2);
    lua_pushstring(L, de->d_name); lua_setfield(L, -2, "name");
    lua_pushstring(L, isdir ? "directory" : "file"); lua_setfield(L, -2, "type");
    lua_rawseti(L, -2, ++i);
  }
  closedir(d);
  return 1;
}
static int fs_isdir(lua_State *L) {
  struct stat st;
  lua_pushboolean(L, stat(tu154_path(luaL_checkstring(L, 1)), &st) == 0 && S_ISDIR(st.st_mode));
  return 1;
}
static const luaL_Reg fslib[] = { {"mkdirs", fs_mkdirs}, {"list", fs_list}, {"isdir", fs_isdir}, {NULL, NULL} };
// time
static double now_s(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}
static int l_hrtime(lua_State *L) { lua_pushnumber(L, now_s()); return 1; }
static uint32_t tobit(lua_State *L, int i) {
  union { lua_Number n; uint64_t b; } u;
  u.n = luaL_checknumber(L, i) + 6755399441055744.0;
  return (uint32_t)u.b;
}
static int bret(lua_State *L, uint32_t r) { lua_pushnumber(L, (lua_Number)(int32_t)r); return 1; }
static int b_tobit(lua_State *L) { return bret(L, tobit(L, 1)); }
static int b_bnot(lua_State *L) { return bret(L, ~tobit(L, 1)); }
static int b_band(lua_State *L) { int n = lua_gettop(L), i; uint32_t r = tobit(L, 1); for (i = 2; i <= n; i++) r &= tobit(L, i); return bret(L, r); }
static int b_bor(lua_State *L) { int n = lua_gettop(L), i; uint32_t r = tobit(L, 1); for (i = 2; i <= n; i++) r |= tobit(L, i); return bret(L, r); }
static int b_bxor(lua_State *L) { int n = lua_gettop(L), i; uint32_t r = tobit(L, 1); for (i = 2; i <= n; i++) r ^= tobit(L, i); return bret(L, r); }
static int b_lshift(lua_State *L) { uint32_t b = tobit(L, 1), n = tobit(L, 2) & 31; return bret(L, b << n); }
static int b_rshift(lua_State *L) { uint32_t b = tobit(L, 1), n = tobit(L, 2) & 31; return bret(L, b >> n); }
static int b_arshift(lua_State *L) { uint32_t b = tobit(L, 1), n = tobit(L, 2) & 31; return bret(L, (uint32_t)((int32_t)b >> n)); }
static int b_rol(lua_State *L) { uint32_t b = tobit(L, 1), n = tobit(L, 2) & 31; return bret(L, (b << n) | (b >> ((32 - n) & 31))); }
static int b_ror(lua_State *L) { uint32_t b = tobit(L, 1), n = tobit(L, 2) & 31; return bret(L, (b >> n) | (b << ((32 - n) & 31))); }
static int b_bswap(lua_State *L) { uint32_t b = tobit(L, 1); b = (b >> 24) | ((b >> 8) & 0xff00) | ((b & 0xff00) << 8) | (b << 24); return bret(L, b); }
static int b_tohex(lua_State *L) {
  uint32_t b = tobit(L, 1);
  int n = lua_isnoneornil(L, 2) ? 8 : (int)luaL_checknumber(L, 2), i;
  const char *hex = "0123456789abcdef";
  char buf[9];
  if (n < 0) { n = -n; hex = "0123456789ABCDEF"; }
  if (n > 8) n = 8;
  buf[n] = 0;
  for (i = n - 1; i >= 0; i--) { buf[i] = hex[b & 15]; b >>= 4; }
  lua_pushstring(L, buf);
  return 1;
}
static const luaL_Reg bitlib[] = {
  {"tobit", b_tobit}, {"bnot", b_bnot}, {"band", b_band}, {"bor", b_bor}, {"bxor", b_bxor}, {"lshift", b_lshift},
  {"rshift", b_rshift}, {"arshift", b_arshift}, {"rol", b_rol}, {"ror", b_ror}, {"bswap", b_bswap}, {"tohex", b_tohex}, {NULL, NULL}};
// property store One entry per dataref/property: X-Plane types (float32, int32, double, byte string, float32[], int32[]).
enum { T_F = 1, T_I, T_D, T_S, T_FA, T_IA };
typedef struct { char *name; int type, size, cap, grow, nres, minsz, maxsz; uint32_t hash; void *data; } Entry;
static Entry *E = NULL;
static int nE = 0, capE = 0;
static uint64_t nGets = 0, nSets = 0;
// name index: open addressing, power-of-two table of handle+1 (0 = empty)
static int *H = NULL;
static int capH = 0;
static uint32_t strhash(const char *s) { uint32_t h = 2166136261u; while (*s) { h ^= (unsigned char)*s++; h *= 16777619u; } return h; }
static void index_put(int handle) {
  uint32_t m = (uint32_t)capH - 1, i = E[handle].hash & m;
  while (H[i]) i = (i + 1) & m;
  H[i] = handle + 1;
}
static void index_grow(void) {
  int i;
  capH = capH ? capH * 2 : 8192;
  free(H);
  H = (int *)calloc((size_t)capH, sizeof(int));
  if (!H) tu154_fatal(NULL, "store: out of memory");
  for (i = 0; i < nE; i++) index_put(i);
}
static int index_find(const char *name) {
  uint32_t h, m, i;
  if (!capH) return -1;
  h = strhash(name); m = (uint32_t)capH - 1; i = h & m;
  while (H[i]) { Entry *e = &E[H[i] - 1]; if (e->hash == h && !strcmp(e->name, name)) return H[i] - 1; i = (i + 1) & m; }
  return -1;
}
static int typecode(const char *t) {
  if (!strcmp(t, "f")) return T_F; if (!strcmp(t, "i")) return T_I; if (!strcmp(t, "d")) return T_D;
  if (!strcmp(t, "s")) return T_S; if (!strcmp(t, "fa")) return T_FA; if (!strcmp(t, "ia")) return T_IA;
  return 0;
}
static int32_t toi32(double x) {  // C cast semantics: truncation toward zero (assumed X-Plane int dataref write)
  if (x != x) return 0;
  if (x >= 2147483647.0) return 2147483647;
  if (x <= -2147483648.0) return (int32_t)-2147483647 - 1;
  return (int32_t)x;
}
static double argnum(lua_State *L, int idx) {
  int t = lua_type(L, idx);
  if (t == LUA_TNUMBER) return lua_tonumber(L, idx);
  if (t == LUA_TBOOLEAN) return lua_toboolean(L, idx) ? 1.0 : 0.0;
  if (t == LUA_TSTRING) return lua_tonumber(L, idx);
  return 0.0;
}
static void str_assign(Entry *e, const char *s, size_t n) {
  if ((int)n + 1 > e->cap) { e->cap = (int)n + 64; e->data = realloc(e->data, (size_t)e->cap); if (!e->data) tu154_fatal(NULL, "store: out of memory"); }
  memcpy(e->data, s, n);
  ((char *)e->data)[n] = 0;
  e->size = (int)n;
}
static double elem_get(Entry *e, int i) {  // 0-based
  switch (e->type) {
    case T_F: case T_FA: return (double)((float *)e->data)[i];
    case T_I: case T_IA: return (double)((int32_t *)e->data)[i];
    case T_D: return ((double *)e->data)[i];
  }
  return 0;
}
static void elem_set(Entry *e, int i, double x) {
  switch (e->type) {
    case T_F: case T_FA: ((float *)e->data)[i] = (float)x; break;  // float32 rounding as X-Plane
    case T_I: case T_IA: ((int32_t *)e->data)[i] = toi32(x); break;
    case T_D: ((double *)e->data)[i] = x; break;
  }
}
// Array size rule.
static void arr_resize(Entry *e, int n) {
  if (n < 0) n = 0;
  if (n == e->size) return;
  if (n > e->cap) {
    int nc = n > 2 * e->cap ? n : 2 * e->cap;
    e->data = realloc(e->data, (size_t)nc * 4);
    if (!e->data) tu154_fatal(NULL, "store: out of memory");
    e->cap = nc;
  }
  if (n > e->size) memset((char *)e->data + (size_t)e->size * 4, 0, (size_t)(n - e->size) * 4);
  if (e->nres++ == 0) e->minsz = e->maxsz = n;
  if (n < e->minsz) e->minsz = n;
  if (n > e->maxsz) e->maxsz = n;
  e->size = n;
}
// store.new(name, type, size, default, grow) -> handle (an existing name returns its handle)
static int s_new(lua_State *L) {
  const char *name = luaL_checkstring(L, 1);
  int type = typecode(luaL_checkstring(L, 2));
  int size = (int)luaL_optnumber(L, 3, 1), i;
  Entry *e;
  if (!type) return luaL_error(L, "store.new: bad type for %s", name);
  if ((i = index_find(name)) >= 0) { lua_pushinteger(L, i); return 1; }
  if (size < 1) size = 1;
  if (nE == capE) { capE = capE ? capE * 2 : 4096; E = (Entry *)realloc(E, sizeof(Entry) * (size_t)capE); if (!E) tu154_fatal(L, "store: out of memory"); }
  e = &E[nE];
  memset(e, 0, sizeof(*e));
  e->name = strdup(name);
  e->hash = strhash(name);
  e->type = type;
  if (type == T_S) {
    if (lua_type(L, 4) == LUA_TSTRING) { size_t n; const char *s = lua_tolstring(L, 4, &n); str_assign(e, s, n); }
    else str_assign(e, "", 0);
  } else {
    size_t esz = (type == T_D) ? sizeof(double) : 4;
    if (type == T_F || type == T_I || type == T_D) size = 1;
    else e->grow = lua_toboolean(L, 5);
    e->size = e->cap = size;
    e->data = calloc((size_t)size, esz);
    if (!e->data) tu154_fatal(L, "store: out of memory");
    if (lua_istable(L, 4)) { int n = (int)lua_objlen(L, 4); for (i = 0; i < n && i < size; i++) { lua_rawgeti(L, 4, i + 1); elem_set(e, i, argnum(L, -1)); lua_pop(L, 1); } }
    else if (!lua_isnoneornil(L, 4)) { double d = argnum(L, 4); if (type == T_FA || type == T_IA) { for (i = 0; i < size; i++) elem_set(e, i, d); } else elem_set(e, 0, d); }
  }
  nE++;
  if (nE * 2 > capH) index_grow(); else index_put(nE - 1);
  lua_pushinteger(L, nE - 1);
  return 1;
}
static Entry *checkentry(lua_State *L, int idx) {
  int h = (int)luaL_checkinteger(L, idx);
  if (h < 0 || h >= nE) { luaL_error(L, "store: bad handle %d", h); return NULL; }
  return &E[h];
}
// push the value of entry e (elem 1-based, 0 = whole), cast = floor for int handles on float entries
static void push_value(lua_State *L, Entry *e, int elem, int cast) {
  if (e->type == T_S) { lua_pushlstring(L, (const char *)e->data, (size_t)e->size); return; }
  if ((e->type == T_FA || e->type == T_IA) && elem == 0) {
    int i;
    lua_createtable(L, e->size, 0);
    for (i = 0; i < e->size; i++) { double x = elem_get(e, i); lua_pushnumber(L, cast ? floor(x) : x); lua_rawseti(L, -2, i + 1); }
    return;
  }
  {
    int i = elem > 0 ? elem - 1 : 0;
    double x = (i < e->size) ? elem_get(e, i) : 0.0;
    lua_pushnumber(L, cast ? floor(x) : x);
  }
}
// write value at stack idx into entry e
static void write_value(lua_State *L, Entry *e, int elem, int cast, int idx) {
  if (e->type == T_S) {
    size_t n; const char *s;
    int t = lua_type(L, idx);
    if (t == LUA_TBOOLEAN) { s = lua_toboolean(L, idx) ? "true" : "false"; str_assign(e, s, strlen(s)); return; }
    s = (t == LUA_TSTRING || t == LUA_TNUMBER) ? lua_tolstring(L, idx, &n) : NULL;
    if (!s) { str_assign(e, "", 0); return; }
    str_assign(e, s, n);
    return;
  }
  if ((e->type == T_FA || e->type == T_IA) && elem == 0) {
    if (lua_istable(L, idx)) {
      int n = (int)lua_objlen(L, idx), i;
      if (e->grow && n != e->size) arr_resize(e, n);
      for (i = 0; i < n && i < e->size; i++) { double x; lua_rawgeti(L, idx, i + 1); x = argnum(L, -1); lua_pop(L, 1); elem_set(e, i, cast ? floor(x) : x); }
    } else if (e->size > 0) { double x = argnum(L, idx); elem_set(e, 0, cast ? floor(x) : x); }
    return;
  }
  {
    int i = elem > 0 ? elem - 1 : 0;
    double x = argnum(L, idx);
    if (i < e->size) elem_set(e, i, cast ? floor(x) : x);
    else if (e->grow && i < 1048576) { arr_resize(e, i + 1); elem_set(e, i, cast ? floor(x) : x); }
  }
}
// store.get(h [, elem [, cast]]), store.set(h, elem, cast, value)
static int s_get(lua_State *L) { Entry *e = checkentry(L, 1); if (!e) return 0; push_value(L, e, (int)luaL_optinteger(L, 2, 0), (int)luaL_optinteger(L, 3, 0)); return 1; }
static int s_set(lua_State *L) { Entry *e = checkentry(L, 1); if (!e) return 0; write_value(L, e, (int)luaL_optinteger(L, 2, 0), (int)luaL_optinteger(L, 3, 0), 4); return 0; }
static int s_info(lua_State *L) {
  static const char *tn[] = {"?", "f", "i", "d", "s", "fa", "ia"};
  Entry *e = checkentry(L, 1); if (!e) return 0;
  lua_pushstring(L, tn[e->type]); lua_pushinteger(L, e->size); lua_pushstring(L, e->name); lua_pushboolean(L, e->grow);
  return 4;
}
// store.find(name) -> handle or nil (C name index: the MSFS bridge resolves names without Lua)
static int s_find(lua_State *L) { int h = index_find(luaL_checkstring(L, 1)); if (h < 0) lua_pushnil(L); else lua_pushinteger(L, h); return 1; }
static int s_count(lua_State *L) { lua_pushinteger(L, nE); return 1; }
static int s_stats(lua_State *L) { lua_pushnumber(L, (lua_Number)nGets); lua_pushnumber(L, (lua_Number)nSets); return 2; }
static int s_resetstats(lua_State *L) { (void)L; nGets = nSets = 0; return 0; }
// store.resizes() -> { name = {count, min, max, now}, ... } for arrays whose size changed
static int s_resizes(lua_State *L) {
  int i;
  lua_newtable(L);
  for (i = 0; i < nE; i++) {
    Entry *e = &E[i];
    if (!e->nres) continue;
    lua_createtable(L, 4, 0);
    lua_pushinteger(L, e->nres); lua_rawseti(L, -2, 1);
    lua_pushinteger(L, e->minsz); lua_rawseti(L, -2, 2);
    lua_pushinteger(L, e->maxsz); lua_rawseti(L, -2, 3);
    lua_pushinteger(L, e->size); lua_rawseti(L, -2, 4);
    lua_setfield(L, -2, e->name);
  }
  return 1;
}
// add dt to a scalar entry (time datarefs)
static int s_add(lua_State *L) { Entry *e = checkentry(L, 1); if (!e) return 0; if (e->size > 0 && e->type != T_S) elem_set(e, 0, elem_get(e, 0) + luaL_checknumber(L, 2)); return 0; }
static const void *mtStorePtr = NULL, *mtLocalPtr = NULL;
static int refMtStore = LUA_NOREF, refMtLocal = LUA_NOREF;
// Empties the store (after lua_close: Lua property objects hold handles).
void tu154_store_reset(void) {
  int i;
  for (i = 0; i < nE; i++) { free(E[i].name); free(E[i].data); }
  free(E); E = NULL; nE = capE = 0;
  free(H); H = NULL; capH = 0;
  nGets = nSets = 0;
  mtStorePtr = mtLocalPtr = NULL;
  refMtStore = refMtLocal = LUA_NOREF;
}
// Registers storeMT and localPropMT from shim.lua for pointer-equal fast paths in l_get / l_set.
static int s_bindmt(lua_State *L) {
  if (refMtStore != LUA_NOREF) { luaL_unref(L, LUA_REGISTRYINDEX, refMtStore); refMtStore = LUA_NOREF; }
  if (refMtLocal != LUA_NOREF) { luaL_unref(L, LUA_REGISTRYINDEX, refMtLocal); refMtLocal = LUA_NOREF; }
  mtStorePtr = mtLocalPtr = NULL;
  if (lua_istable(L, 1)) {
    mtStorePtr = lua_topointer(L, 1);
    lua_pushvalue(L, 1);
    refMtStore = luaL_ref(L, LUA_REGISTRYINDEX);
  }
  if (lua_istable(L, 2)) {
    mtLocalPtr = lua_topointer(L, 2);
    lua_pushvalue(L, 2);
    refMtLocal = luaL_ref(L, LUA_REGISTRYINDEX);
  }
  return 0;
}
// C accessors for the MSFS bridge (vm\tu154_msfs.cpp: the L:1 export/import loops run in C over these).
int tu154_store_find(const char *name) { return index_find(name); }
int tu154_store_info(int h, int *type, int *size) {
  if (h < 0 || h >= nE) return 0;
  *type = E[h].type; *size = E[h].size;
  return 1;
}
const char *tu154_store_name(int h) { return (h >= 0 && h < nE) ? E[h].name : ""; }
int tu154_store_elem_get(int h, int i, double *out) {
  Entry *e;
  if (h < 0 || h >= nE) return 0;
  e = &E[h];
  if (e->type == T_S || i < 0 || i >= e->size) return 0;
  *out = elem_get(e, i);
  return 1;
}
int tu154_store_elem_set(int h, int i, double x) {
  Entry *e;
  if (h < 0 || h >= nE) return 0;
  e = &E[h];
  if (e->type == T_S || i < 0 || i >= e->size) return 0;
  elem_set(e, i, x);
  return 1;
}
static int is_store_prop(lua_State *L, int idx, int *h, int *elem, int *cast) {
  lua_rawgeti(L, idx, 1);
  if (lua_type(L, -1) != LUA_TNUMBER) { lua_pop(L, 1); return 0; }
  *h = (int)lua_tointeger(L, -1);
  lua_rawgeti(L, idx, 2); *elem = (int)lua_tointeger(L, -1);
  lua_rawgeti(L, idx, 3); *cast = (int)lua_tointeger(L, -1);
  lua_pop(L, 3);
  return *h >= 0 && *h < nE;
}
static int is_prop(lua_State *L, int idx) { int r; lua_pushliteral(L, "__p"); lua_rawget(L, idx); r = lua_toboolean(L, -1); lua_pop(L, 1); return r; }
static int is_any_prop_tbl(lua_State *L, int idx) {
  if (lua_getmetatable(L, idx)) {
    const void *mt = lua_topointer(L, -1);
    lua_pop(L, 1);
    if ((mtStorePtr && mt == mtStorePtr) || (mtLocalPtr && mt == mtLocalPtr)) return 1;
  }
  return is_prop(L, idx);
}
static int l_get(lua_State *L) {
  int h, elem, cast, depth = 0;
  lua_settop(L, 1);
  for (;;) {
    int t = lua_type(L, 1);
    if (t == LUA_TTABLE) {
      const void *mt = NULL;
      if (lua_getmetatable(L, 1)) { mt = lua_topointer(L, -1); lua_pop(L, 1); }
      if (mtStorePtr && mt == mtStorePtr) {
        lua_rawgeti(L, 1, 4);
        if (lua_type(L, -1) == LUA_TNUMBER) {
          unsigned int pk = (unsigned int)lua_tointeger(L, -1);
          lua_pop(L, 1);
          h = (int)(pk & 0x7FFFu); cast = (int)((pk >> 15) & 1u); elem = (int)(pk >> 16);
          if (h >= 0 && h < nE) { nGets++; push_value(L, &E[h], elem, cast); return 1; }
        } else {
          lua_pop(L, 1);
        }
        if (is_store_prop(L, 1, &h, &elem, &cast)) { nGets++; push_value(L, &E[h], elem, cast); return 1; }
      } else if (mtLocalPtr && mt == mtLocalPtr) {
        lua_pushliteral(L, "v"); lua_rawget(L, 1);
        int vt = lua_type(L, -1);
        if (vt == LUA_TFUNCTION) { lua_call(L, 0, 1); return 1; }
        if (vt == LUA_TTABLE && is_any_prop_tbl(L, 2) && depth++ < 64) { lua_replace(L, 1); continue; }
        return 1;
      }
      if (!is_prop(L, 1)) return 1;  // plain tables (get(table) returns the table)
      if (is_store_prop(L, 1, &h, &elem, &cast)) { nGets++; push_value(L, &E[h], elem, cast); return 1; }
      lua_pushliteral(L, "v"); lua_rawget(L, 1);
      if (lua_type(L, -1) == LUA_TTABLE && is_any_prop_tbl(L, 2) && depth++ < 64) { lua_replace(L, 1); continue; }
      lua_pop(L, 1);
      lua_getfield(L, 1, "get");
      lua_pushvalue(L, 1);
      lua_call(L, 1, 1);
      return 1;
    }
    if (t == LUA_TFUNCTION) { lua_call(L, 0, 1); return 1; }
    return 1;
  }
}
static int l_set(lua_State *L) {
  int h, elem, cast, depth = 0;
  lua_settop(L, 2);
  for (;;) {
    if (lua_type(L, 1) != LUA_TTABLE) return 0;
    const void *mt = NULL;
    if (lua_getmetatable(L, 1)) { mt = lua_topointer(L, -1); lua_pop(L, 1); }
    if (mtStorePtr && mt == mtStorePtr) {
      lua_rawgeti(L, 1, 4);
      if (lua_type(L, -1) == LUA_TNUMBER) {
        unsigned int pk = (unsigned int)lua_tointeger(L, -1);
        lua_pop(L, 1);
        h = (int)(pk & 0x7FFFu); cast = (int)((pk >> 15) & 1u); elem = (int)(pk >> 16);
        if (h >= 0 && h < nE) { nSets++; write_value(L, &E[h], elem, cast, 2); return 0; }
      } else {
        lua_pop(L, 1);
      }
      if (is_store_prop(L, 1, &h, &elem, &cast)) { nSets++; write_value(L, &E[h], elem, cast, 2); return 0; }
    } else if (mtLocalPtr && mt == mtLocalPtr) {
      lua_pushliteral(L, "v"); lua_rawget(L, 1);
      if (lua_type(L, -1) == LUA_TTABLE && is_any_prop_tbl(L, 3) && depth++ < 64) { lua_replace(L, 1); continue; }
      lua_pop(L, 1);
      lua_pushliteral(L, "v"); lua_pushvalue(L, 2); lua_rawset(L, 1);
      return 0;
    }
    if (!is_prop(L, 1)) return 0;
    if (is_store_prop(L, 1, &h, &elem, &cast)) { nSets++; write_value(L, &E[h], elem, cast, 2); return 0; }
    lua_pushliteral(L, "v"); lua_rawget(L, 1);
    if (lua_type(L, -1) == LUA_TTABLE && is_any_prop_tbl(L, 3) && depth++ < 64) { lua_replace(L, 1); continue; }
    lua_pop(L, 1);
    lua_getfield(L, 1, "set");
    lua_pushvalue(L, 1);
    lua_pushvalue(L, 2);
    lua_call(L, 2, 0);
    return 0;
  }
}
static const luaL_Reg storelib[] = {
  {"new", s_new}, {"get", s_get}, {"set", s_set}, {"info", s_info}, {"count", s_count}, {"stats", s_stats},
  {"resetstats", s_resetstats}, {"add", s_add}, {"find", s_find}, {"resizes", s_resizes}, {"bindmt", s_bindmt}, {NULL, NULL}};
// state
static size_t memNow = 0, memPeak = 0;
static void *l_alloc(void *ud, void *ptr, size_t osize, size_t nsize) {
  (void)ud;
  memNow += nsize; memNow -= osize;
  if (memNow > memPeak) memPeak = memNow;
  if (nsize == 0) { free(ptr); return NULL; }
  return realloc(ptr, nsize);
}
static int l_mem(lua_State *L) { lua_pushnumber(L, (lua_Number)memNow); lua_pushnumber(L, (lua_Number)memPeak); return 2; }
size_t tu154_mem_now(void) { return memNow; }  // Lua heap in bytes (allocator counter)
size_t tu154_mem_peak(void) { return memPeak; }
void tu154_mem_reset_peak(void) { memPeak = memNow; }
static int l_panic(lua_State *L) { tu154_fatal(L, lua_tostring(L, -1) ? lua_tostring(L, -1) : "unprotected Lua error"); return 0; }
lua_State *tu154_newstate(void) {
  lua_State *L = lua_newstate(l_alloc, NULL);
  if (!L) return NULL;
  lua_atpanic(L, l_panic);
  luaL_openlibs(L);
  luaL_register(L, "bit", bitlib); lua_pop(L, 1);
  luaL_register(L, "tu154store", storelib); lua_pop(L, 1);
  luaL_register(L, "tu154fs", fslib); lua_pop(L, 1);
  lua_pushcfunction(L, l_get); lua_setglobal(L, "get");
  lua_pushcfunction(L, l_set); lua_setglobal(L, "set");
  lua_pushcfunction(L, l_hrtime); lua_setglobal(L, "hrtime");
  lua_pushcfunction(L, l_mem); lua_setglobal(L, "tu154mem");
  lua_pushliteral(L, "tu154rt Lua 5.1.5 (WASM, error path E1)"); lua_setglobal(L, "TU154_VM");
  return L;
}
#ifndef TU154_NO_MAIN
int main(int argc, char **argv) {
  lua_State *L;
  int i, rc, base;
  if (argc < 2) { fprintf(stderr, "usage: tu154rt <script.lua> [args]\n"); return 2; }
  L = tu154_newstate();
  if (!L) { fprintf(stderr, "cannot create the Lua state\n"); return 2; }
  lua_createtable(L, argc, 0);
  for (i = 1; i < argc; i++) { lua_pushstring(L, argv[i]); lua_rawseti(L, -2, i - 1); }
  lua_setglobal(L, "arg");
  lua_getglobal(L, "debug"); lua_getfield(L, -1, "traceback"); lua_remove(L, -2);
  base = lua_gettop(L);
  if (luaL_loadfile(L, argv[1]) != 0) { fprintf(stderr, "load error: %s\n", lua_tostring(L, -1)); return 1; }
  rc = lua_pcall(L, 0, 0, base);
  if (rc != 0) { fflush(stdout); fprintf(stderr, "lua error: %s\n", lua_tostring(L, -1)); }
  fflush(stdout);
  lua_close(L);
  return rc ? 1 : 0;
}
#endif
