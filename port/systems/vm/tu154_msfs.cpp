// MSFS 2024 [WASM_SYSTEM] host module for the Tu-154M systems runtime (built by vm/build_msfs.mjs into tu154_systems.wasm).
#include <MSFS/MSFS.h>
#include <MSFS/MSFS_Core.h>
#include <MSFS/MSFS_SystemContext.h>
#include <MSFS/MSFS_Vars.h>
#include <MSFS/MSFS_Events.h>
#include <MSFS/MSFS_Flow.h>
#include <MSFS/MSFS_IO.h>
#include <MSFS/MSFS_CommBus.h>
#ifndef __int64
#define __int64 long long
#endif
#include <MSFS/MSFS_WindowsTypes.h>
#include <SimConnect.h>
#include "tu154_input_events.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <stdarg.h>
#include <stddef.h>
#include <time.h>
#include <sys/stat.h>
extern "C" {
#include "lua.h"
#include "lauxlib.h"
lua_State *tu154_newstate(void);
void tu154_store_reset(void);
void tu154_set_roots(const char *pkg, const char *work);
const char *tu154_path(const char *p);
size_t tu154_mem_now(void);
size_t tu154_mem_peak(void);
int tu154_gcstate(lua_State *L);
extern void (*tu154_fatal_hook)(const char *msg);
void tu154_fatal(lua_State *L, const char *msg);
int tu154_store_elem_get(int h, int i, double *out);
int tu154_store_elem_set(int h, int i, double x);
const char *tu154_store_name(int h);
}
#ifndef BUILD_ID
#define BUILD_ID "dev"
#endif
// Clock & buffered log
static double T0 = 0;
static double now_s() {
  timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}
#define LOG_CAP 262144
#define LOG_FLUSH_S 1.0
static char logBuf[LOG_CAP];
static size_t logLen = 0;
static long logLost = 0;
static FILE *LOG = nullptr;
static bool logOpenedOnce = false;
static double logNext = 0, runT = 0, runEntryT = -1e9;
static char lineBuf[8192];
static void log_flush();
static bool bootSync();
static void lg(const char *fmt, ...) {
  int n = snprintf(lineBuf, sizeof(lineBuf), "[%9.2f] ", now_s() - T0);
  va_list ap;
  va_start(ap, fmt);
  int m = vsnprintf(lineBuf + n, sizeof(lineBuf) - (size_t)n - 1, fmt, ap);
  va_end(ap);
  size_t len = (size_t)n + (m < 0 ? 0 : ((size_t)m < sizeof(lineBuf) - (size_t)n - 1 ? (size_t)m : sizeof(lineBuf) - (size_t)n - 2));
  lineBuf[len++] = '\n';
  if (logLen + len > LOG_CAP) { logLost++; return; }
  memcpy(logBuf + logLen, lineBuf, len);
  logLen += len;
  // until the runtime runs (rtState 2) every line goes to disk at once: a trap during load / boot then still leaves the last step in the log
  if (bootSync()) log_flush();
}
// Module state
static lua_State *L = nullptr;
static FsUnitId uNumber = -1, uBool = -1, uFeet = -1, uSeconds = -1, uPounds = -1;
static int refFrame = LUA_NOREF, refTrace = LUA_NOREF;
static FsZVarId zMs = -1, zFrame = -1, zState = -1, zErrors = -1, zSound = -1;
static FsZVarId zGate = -1, zFlow = -1, zFlows = -1, zRuns = -1, zHold = -1, zFatal = -1;
static FsZVarId zWhere = -1, zLast = -1, zCalls = -1, zPend = -1, zApi = -1, zGc = -1, zHeap = -1, zMem = -1;
static FsZVarId zReload = -1;  // dev-only: L:1:TU_RT_reload >= 0.5 restarts the runtime in place (Lua re-read)
static FsAVarId aPause = -1, aCamera = -1, aOnGround = -1, aAlt = -1, aTankLb = -1;
static FsEVarId eSimTime = -1;
static double simTimeLast = -1, simStallT = 0;
#define SIM_STALL_S 0.25
#define FREEZE_TANKS 6
static double freezeLb[FREEZE_TANKS + 1];
static bool freezeOn = false;
static double rtFrame = 0, rtErrors = 0, rtState = 0, rtSound = 0, cErrors = 0;
static char pkgRoot[8] = "", workRoot[8] = "";
static char rtRoot[200] = "SimObjects/Airplanes/Tu154M/tu154rt";
static int selfDepth = 0;
static double nCalls = 0, lastMark = -1, lastGc = -9, lastMem = -1;
static int locator = 2;
static lua_State *L_for_gc = nullptr;
static bool bootSync() { return rtState != 2 && workRoot[0]; }
static void mark(double code) {
  if (code != lastMark && L_for_gc && rtState != 2 && workRoot[0]) lg("mark %.0f", code);  // boot trail (lg flushes at once)
  if (zWhere >= 0 && code != lastMark) {
    if (zGc >= 0 && L_for_gc) {
      double gc = tu154_gcstate(L_for_gc);
      if (gc != lastGc) { fsVarsZVarSet(zGc, uNumber, gc); lastGc = gc; }
    }
    if (zPend >= 0) fsVarsZVarSet(zPend, uNumber, code);
    fsVarsZVarSet(zWhere, uNumber, code);
    lastMark = code;
  }
}
static inline void api(double c) { if (locator >= 1 && zApi >= 0) fsVarsZVarSet(zApi, uNumber, c); }
static void heapmark(lua_State *S) {
  if (zHeap >= 0 && S) fsVarsZVarSet(zHeap, uNumber, (double)lua_gc(S, LUA_GCCOUNT, 0));
  double mb = (double)(__builtin_wasm_memory_size(0) / 16);
  if (zMem >= 0 && mb != lastMem) { fsVarsZVarSet(zMem, uNumber, mb); lastMem = mb; }
}
static void cmark(double code) { if (locator >= 1) mark(code); }
static void calls() { nCalls++; if (zCalls >= 0) fsVarsZVarSet(zCalls, uNumber, nCalls); }
static FsContext sysCtx = 0;
static bool sysOn = false;
static int otherWarn = 0;
static double stSum = 0, stMax = 0, stT = 0;
static long stN = 0;
// Flow gate
enum { G_WAIT = 0, G_HOLD = 1, G_SETTLE = 2, G_RUN = 3 };
static const char *GATE_NAME[] = { "WAIT", "HOLD", "SETTLE", "RUN" };
#define SETTLE_S 2.0
#define WAIT_S 8.0
#define HOLD_TIMEOUT_S 30.0
#define HOLD_CALM_S 10.0
static int gate = G_WAIT;
static double settleT = 0, waitT = 0, holdT = 0, calmT = 0, lastAlt = 0, lastOnGround = -1;
static bool runEntered = false, killHeld = false, flowHolding = false, flowHoldReleased = false;
static int flowSeq = 0, flowSeqSeen = 0, flowLast = 0, runEntries = 0, moveCause = 0;
static bool flowRegistered = false;
static const char *FLOW_NAME[] = {
  "None", "FltLoad", "FltLoaded", "TeleportStart", "TeleportDone", "BackOnTrackStart",
  "BackOnTrackDone", "SkipStart", "SkipDone", "BackToMainMenu", "RTCStart", "RTCEnd", "ReplayStart", "ReplayEnd",
  "FlightStart", "FlightEnd", "PlaneCrash"
};
static bool flowIsHold(int e) {
  return e == FsFlowEvent_FltLoad || e == FsFlowEvent_TeleportStart || e == FsFlowEvent_BackOnTrackStart ||
         e == FsFlowEvent_SkipStart || e == FsFlowEvent_BackToMainMenu || e == FsFlowEvent_RTCStart ||
         e == FsFlowEvent_ReplayStart || e == FsFlowEvent_FlightEnd || e == FsFlowEvent_PlaneCrash;
}
static bool flowIsDone(int e) {
  return e == FsFlowEvent_FltLoaded || e == FsFlowEvent_TeleportDone || e == FsFlowEvent_BackOnTrackDone ||
         e == FsFlowEvent_SkipDone || e == FsFlowEvent_RTCEnd || e == FsFlowEvent_ReplayEnd || e == FsFlowEvent_FlightStart;
}
static bool camBlocksRun(double c) { int k = (int)c; return (k >= 9 && k <= 15) || k == 19 || k == 27 || k == 30 || k == 33; }
static bool camHoldsRun(double c) { int k = (int)c; return k >= 11 && k <= 15; }
static void onFlow(FsFlowEvent ev, const char *buf, unsigned int size, void *) {
  int e = (int)ev;
  flowSeq++; flowLast = e; flowHoldReleased = false;
  if (e == FsFlowEvent_FltLoaded || e == FsFlowEvent_TeleportDone || e == FsFlowEvent_BackOnTrackDone ||
      e == FsFlowEvent_SkipDone || e == FsFlowEvent_PlaneCrash) moveCause = e;
  char flt[160] = "";
  if (buf && size > 0) {
    size_t n = strnlen(buf, size < sizeof(flt) - 1 ? size : sizeof(flt) - 1);
    memcpy(flt, buf, n); flt[n] = 0;
  }
  lg("flow event %s (%d)%s%s%s; gate %s", e >= 0 && e <= 16 ? FLOW_NAME[e] : "?", e, flt[0] ? " \"" : "", flt, flt[0] ? "\"" : "", GATE_NAME[gate]);
}
// Key event ring & SimConnect input group
#define KEY_BASE 0x10000
#define KEY_SPAN 8192
static unsigned char watchBits[KEY_SPAN / 8], latchBits[KEY_SPAN / 8], scBits[KEY_SPAN / 8];
struct KEv { int id; double p0, p1; };
static KEv ring[512];
static int rHead = 0, rCount = 0, rDropped = 0;
enum { SRC_FS = 1, SRC_SC = 2 };
struct Echo { int id; double p0; long frame; unsigned char used; };
static Echo echo[64];
static long frameNo = 0;
static bool consuming = false;
struct Latch { int id; double p0, p1; };
static Latch latch[64];
static int nLatch = 0;
struct Seen { int id; double p0; long frame; unsigned char src; };
static Seen seenQ[64];
static int seenNext = 0;
static long inSC = 0, inFS = 0, inPaired = 0, inLatched = 0;
static double pval(const FsVarParamVariant &v) {
  if (v.type == FsVarParamTypeInteger) return (double)(int)v.intValue;
  if (v.type == FsVarParamTypeDouble) return v.doubleValue;
  return 0;
}
static bool bit(const unsigned char *b, int id) { int k = id - KEY_BASE; return k >= 0 && k < KEY_SPAN && (b[k >> 3] & (1 << (k & 7))); }
static void setbit(unsigned char *b, int id) { int k = id - KEY_BASE; if (k >= 0 && k < KEY_SPAN) b[k >> 3] |= (unsigned char)(1 << (k & 7)); }
static bool echo_consume(int id, double p0, int src) {
  for (int i = 0; i < 64; i++) {
    if (echo[i].id == id && frameNo - echo[i].frame <= 30 && !(echo[i].used & src) &&
        (echo[i].p0 - p0 < 0.5 && p0 - echo[i].p0 < 0.5)) {
      echo[i].used |= (unsigned char)src;
      return true;
    }
  }
  return false;
}
static void key_in(int id, double p0, double p1, int src) {
  if (selfDepth > 0 || echo_consume(id, p0, src)) return;
  for (int i = 0; i < 64; i++) {
    if (seenQ[i].id == id && seenQ[i].src != src && frameNo - seenQ[i].frame <= 2 && seenQ[i].p0 == p0) {
      seenQ[i].id = 0; inPaired++; return;
    }
  }
  seenQ[seenNext] = { id, p0, frameNo, (unsigned char)src };
  seenNext = (seenNext + 1) % 64;
  if (src == SRC_SC) inSC++; else inFS++;
  if (!consuming) {
    if (!bit(latchBits, id)) return;
    int i = 0;
    while (i < nLatch && latch[i].id != id) i++;
    if (i == nLatch) { if (nLatch == 64) return; nLatch++; }
    latch[i] = { id, p0, p1 };
    inLatched++;
    return;
  }
  if (rCount == 512) { rDropped++; return; }
  KEv &e = ring[(rHead + rCount) % 512];
  e.id = id; e.p0 = p0; e.p1 = p1;
  rCount++;
}
static void onKey(FsEventId id, FsVarParamArray *p, void *) {
  if (!bit(watchBits, (int)id)) return;
  double p0 = (p && p->size > 0 && p->array) ? pval(p->array[0]) : 0;
  double p1 = (p && p->size > 1 && p->array) ? pval(p->array[1]) : 0;
  key_in((int)id, p0, p1, SRC_FS);
}
static void latch_flush() {
  for (int i = 0; i < nLatch && rCount < 512; i++) {
    KEv &e = ring[(rHead + rCount) % 512];
    e.id = latch[i].id; e.p0 = latch[i].p0; e.p1 = latch[i].p1;
    rCount++;
  }
  nLatch = 0;
}
#define SC_GROUP_INPUT 1
#define SC_DEF_TRAFFIC 101
#define SC_REQ_TRAFFIC 101
#define SC_EVT_PAUSE_EX1 0x7F000001
static HANDLE hSC = 0;
static bool scOk = false;
static int scMapped = 0, scExceptions = 0;
static DWORD scPriority = 0;
#define N_INPUT (sizeof(INPUT_EVENTS) / sizeof(INPUT_EVENTS[0]))
static DWORD scSendMap[N_INPUT], scSendAdd[N_INPUT];
static volatile unsigned scPauseState = 0;
#define TR_MAX 96
static double trBuf[TR_MAX * 4], trReady[TR_MAX * 4];
static unsigned trObj[TR_MAX], trReadyObj[TR_MAX];
static int trN = 0, trReadyN = 0, trSeq = 0;
static bool trDefined = false;
static void CALLBACK scDispatch(SIMCONNECT_RECV *p, DWORD cb, void *) {
  if (!p) return;
  if (p->dwID == SIMCONNECT_RECV_ID_SIMOBJECT_DATA_BYTYPE &&
      cb >= sizeof(SIMCONNECT_RECV_SIMOBJECT_DATA_BYTYPE) - sizeof(DWORD) + 4 * sizeof(double)) {
    SIMCONNECT_RECV_SIMOBJECT_DATA_BYTYPE *d = (SIMCONNECT_RECV_SIMOBJECT_DATA_BYTYPE *)p;
    if (d->dwRequestID != SC_REQ_TRAFFIC) return;
    if (d->dwentrynumber <= 1) trN = 0;
    if (trN < TR_MAX) {
      memcpy(&trBuf[trN * 4], &d->dwData, 4 * sizeof(double));
      trObj[trN] = (unsigned)d->dwObjectID;
      trN++;
    }
    if (d->dwentrynumber >= d->dwoutof) {
      memcpy(trReady, trBuf, sizeof(double) * 4 * trN);
      memcpy(trReadyObj, trObj, sizeof(unsigned) * trN);
      trReadyN = trN; trSeq++;
    }
    return;
  }
  if (p->dwID == SIMCONNECT_RECV_ID_EVENT && cb >= sizeof(SIMCONNECT_RECV_EVENT)) {
    SIMCONNECT_RECV_EVENT *e = (SIMCONNECT_RECV_EVENT *)p;
    if (e->uEventID == SC_EVT_PAUSE_EX1) {
      if (e->dwData != scPauseState) lg("Pause_EX1 %u -> %u", scPauseState, (unsigned)e->dwData);
      scPauseState = (unsigned)e->dwData;
      return;
    }
    if (bit(scBits, (int)e->uEventID)) key_in((int)e->uEventID, (double)(int)e->dwData, 0, SRC_SC);
  } else if (p->dwID == SIMCONNECT_RECV_ID_EVENT_EX1 && cb >= sizeof(SIMCONNECT_RECV_EVENT_EX1)) {
    SIMCONNECT_RECV_EVENT_EX1 *e = (SIMCONNECT_RECV_EVENT_EX1 *)p;
    if (bit(scBits, (int)e->uEventID)) key_in((int)e->uEventID, (double)(int)e->dwData0, (double)(int)e->dwData1, SRC_SC);
  } else if (p->dwID == SIMCONNECT_RECV_ID_EXCEPTION && cb >= sizeof(SIMCONNECT_RECV_EXCEPTION)) {
    SIMCONNECT_RECV_EXCEPTION *x = (SIMCONNECT_RECV_EXCEPTION *)p;
    const char *what = "";
    for (size_t i = 0; i < N_INPUT && !what[0]; i++) {
      if (x->dwSendID && (x->dwSendID == scSendMap[i] || x->dwSendID == scSendAdd[i])) what = INPUT_EVENTS[i].name;
    }
    if (scExceptions++ < 40) {
      lg("SimConnect exception %u (send id %u, param %u)%s%s",
         (unsigned)x->dwException, (unsigned)x->dwSendID, (unsigned)x->dwIndex, what[0] ? " for " : "", what);
    }
  } else if (p->dwID == SIMCONNECT_RECV_ID_OPEN) {
    lg("SimConnect open");
  } else if (p->dwID == SIMCONNECT_RECV_ID_QUIT) {
    lg("SimConnect quit");
    scOk = false;
  }
}
static void sc_open() {
  if (SimConnect_Open(&hSC, "tu154 systems", 0, 0, 0, 0) != S_OK) {
    lg("SimConnect_Open failed: Events API only");
    hSC = 0;
    return;
  }
  int bad = 0;
  for (size_t i = 0; i < N_INPUT; i++) {
    int id = INPUT_EVENTS[i].id;
    HRESULT h1 = SimConnect_MapClientEventToSimEvent(hSC, (DWORD)id, INPUT_EVENTS[i].name);
    SimConnect_GetLastSentPacketID(hSC, &scSendMap[i]);
    HRESULT h2 = SimConnect_AddClientEventToNotificationGroup(hSC, SC_GROUP_INPUT, (DWORD)id, (INPUT_EVENTS[i].flags & 1) ? TRUE : FALSE);
    SimConnect_GetLastSentPacketID(hSC, &scSendAdd[i]);
    if (h1 != S_OK || h2 != S_OK) { bad++; lg("SimConnect input mapping refused: %s", INPUT_EVENTS[i].name); continue; }
    setbit(scBits, id);
    if (INPUT_EVENTS[i].flags & 2) setbit(latchBits, id);
    scMapped++;
  }
  scPriority = SIMCONNECT_GROUP_PRIORITY_HIGHEST;
  SimConnect_SetNotificationGroupPriority(hSC, SC_GROUP_INPUT, scPriority);
  SimConnect_SubscribeToSystemEvent(hSC, SC_EVT_PAUSE_EX1, "Pause_EX1");
  api(10); scOk = SimConnect_CallDispatch(hSC, scDispatch, nullptr) == S_OK; api(0);
  lg("SimConnect input group: %d events mapped (%d refused), dispatch %s", scMapped, bad, scOk ? "set" : "FAILED");
}
static void sc_owner(bool felisOwns, const char *why) {
  if (!hSC) return;
  DWORD want = felisOwns ? SIMCONNECT_GROUP_PRIORITY_HIGHEST_MASKABLE : SIMCONNECT_GROUP_PRIORITY_HIGHEST;
  if (want == scPriority) return;
  scPriority = want;
  HRESULT hr = SimConnect_SetNotificationGroupPriority(hSC, SC_GROUP_INPUT, want);
  lg("SimConnect input group: %s (%s)%s",
     felisOwns ? "HIGHEST_MASKABLE (Felis owns controls)" : "HIGHEST (MSFS owns controls)",
     why, hr == S_OK ? "" : " - FAILED");
}
// Export / import / watch tables
struct Exp { int h, elem; FsZVarId z; double last, held, tHold, hold, raw, tEdge; unsigned char valid, twoway, pend, rep, want; char *name; };
static Exp *X = nullptr;
static int nX = 0, capX = 0;
struct ZW { FsZVarId z; double last; unsigned char init; char *name; };
static ZW *W = nullptr;
static int nW = 0, capW = 0;
struct Rd { int h, elem, id; FsUnitId u; unsigned char isE, hasP, hasLast, warned; FsVarParamVariant pv; double sc, of, last; char *pstr; char *key; };
static Rd *RD = nullptr;
static int nRD = 0, capRD = 0;
static long rdNonFinite = 0;
template <class T> static T *grow(T *p, int *cap, int need) {
  if (need <= *cap) return p;
  int nc = *cap ? *cap * 2 : 256;
  while (nc < need) nc *= 2;
  T *q = (T *)realloc(p, sizeof(T) * (size_t)nc);
  if (!q) { lg("FATAL: out of memory (tables)"); abort(); }
  *cap = nc;
  return q;
}
static bool same(double a, double b) { return a == b || (a != a && b != b); }
static char *dupstr(const char *s) { if (!s) return nullptr; size_t n = strlen(s) + 1; char *d = (char *)malloc(n); if (d) memcpy(d, s, n); return d; }
// `msfs` Lua C library
static double num(lua_State *S, int i) { return lua_isnumber(S, i) ? lua_tonumber(S, i) : 0.0; }
static int inum(lua_State *S, int i) { return lua_isnumber(S, i) ? (int)lua_tointeger(S, i) : -1; }
static void param_at(lua_State *S, int i, FsVarParamArray &pa, FsVarParamVariant &v) {
  pa.size = 0; pa.array = nullptr;
  if (lua_type(S, i) == LUA_TNUMBER) { v.type = FsVarParamTypeInteger; v.intValue = (unsigned int)lua_tointeger(S, i); pa.size = 1; pa.array = &v; }
  else if (lua_type(S, i) == LUA_TSTRING) { v.type = FsVarParamTypeString; v.stringValue = (char *)lua_tostring(S, i); pa.size = 1; pa.array = &v; }
}
static int m_unit(lua_State *S) { const char *n = lua_tostring(S, 1); lua_pushinteger(S, n ? fsVarsGetUnitId(n) : -1); return 1; }
static int m_avar(lua_State *S) { const char *n = lua_tostring(S, 1); lua_pushinteger(S, n ? fsVarsGetAVarId(n) : -1); return 1; }
static int m_aget(lua_State *S) {
  FsVarParamArray pa; FsVarParamVariant v;
  double r = 0;
  param_at(S, 3, pa, v);
  api(1); FsVarError e = fsVarsAVarGet(inum(S, 1), inum(S, 2), pa, &r); api(0);
  if (e != FS_VAR_ERROR_NONE) { lua_pushnil(S); lua_pushinteger(S, (int)e); return 2; }
  lua_pushnumber(S, r);
  return 1;
}
static int m_aset(lua_State *S) {
  if (gate != G_RUN) { lua_pushboolean(S, 0); return 1; }
  FsVarParamArray pa; FsVarParamVariant v;
  param_at(S, 3, pa, v);
  if (locator >= 2 && zLast >= 0) fsVarsZVarSet(zLast, uNumber, inum(S, 1) * 100.0 + (lua_type(S, 3) == LUA_TNUMBER ? (double)lua_tointeger(S, 3) : 0.0));
  if (inum(S, 1) < 0 || inum(S, 2) < 0) { lua_pushboolean(S, 0); return 1; }
  api(2); bool okA = fsVarsAVarSet(inum(S, 1), inum(S, 2), pa, num(S, 4)) == FS_VAR_ERROR_NONE; api(0);
  lua_pushboolean(S, okA);
  return 1;
}
static int m_evar(lua_State *S) { const char *n = lua_tostring(S, 1); lua_pushinteger(S, n ? fsVarsGetEVarId(n) : -1); return 1; }
static int m_eget(lua_State *S) {
  double r = 0;
  api(6); FsVarError eE = fsVarsEVarGet(inum(S, 1), inum(S, 2), &r); api(0);
  if (eE != FS_VAR_ERROR_NONE) { lua_pushnil(S); return 1; }
  lua_pushnumber(S, r);
  return 1;
}
static int m_lvar(lua_State *S) { const char *n = lua_tostring(S, 1); lua_pushinteger(S, n ? (lua_Integer)fsVarsGetLVarId(n) : -1); return 1; }
static int m_lget(lua_State *S) {
  double r = 0;
  lua_Integer id = (lua_Integer)inum(S, 1);
  if (id < 0 || fsVarsLVarGet((FsLVarId)id, uNumber, &r) != FS_VAR_ERROR_NONE) { lua_pushnil(S); return 1; }
  lua_pushnumber(S, r);
  return 1;
}
static int m_zvar(lua_State *S) { const char *n = lua_tostring(S, 1); lua_pushinteger(S, n ? fsVarsRegisterZVar(n) : -1); return 1; }
static int m_zget(lua_State *S) { double r = 0; api(4); fsVarsZVarGet(inum(S, 1), uNumber, &r); api(0); lua_pushnumber(S, r); return 1; }
static int m_zset(lua_State *S) { api(5); fsVarsZVarSet(inum(S, 1), uNumber, num(S, 2)); api(0); return 0; }
static int m_key(lua_State *S) {
  int id = inum(S, 1), n = lua_gettop(S) - 1;
  if (id < 0 || gate != G_RUN) return 0;
  if (n > 5) n = 5;
  if (n < 0) n = 0;
  FsVarParamVariant v[5];
  for (int i = 0; i < n; i++) { v[i].type = FsVarParamTypeInteger; v[i].intValue = (unsigned int)(int)num(S, i + 2); }
  FsVarParamArray pa; pa.size = (unsigned int)n; pa.array = n ? v : nullptr;
  int slot = (int)(frameNo % 64);
  for (int i = 0; i < 64; i++) if (echo[i].id == 0 || frameNo - echo[i].frame > 30) { slot = i; break; }
  echo[slot].id = id; echo[slot].p0 = n ? (double)(int)v[0].intValue : 0; echo[slot].frame = frameNo; echo[slot].used = 0;
  if (locator >= 2 && zLast >= 0) fsVarsZVarSet(zLast, uNumber, -(double)id);
  selfDepth++;
  api(3); fsEventsTriggerKeyEvent(id, pa); api(0);
  selfDepth--;
  return 0;
}
static int m_keywatch(lua_State *S) { int k = inum(S, 1) - KEY_BASE; if (k >= 0 && k < KEY_SPAN) watchBits[k >> 3] |= (unsigned char)(1 << (k & 7)); return 0; }
static int m_keys(lua_State *S) {
  lua_createtable(S, rCount * 3, 0);
  int j = 0;
  while (rCount > 0) {
    KEv &e = ring[rHead];
    lua_pushinteger(S, e.id); lua_rawseti(S, -2, ++j);
    lua_pushnumber(S, e.p0); lua_rawseti(S, -2, ++j);
    lua_pushnumber(S, e.p1); lua_rawseti(S, -2, ++j);
    rHead = (rHead + 1) % 512; rCount--;
  }
  return 1;
}
static int m_zw_add(lua_State *S) {
  W = grow(W, &capW, nW + 1);
  W[nW].z = inum(S, 1); W[nW].last = 0; W[nW].init = 0; W[nW].name = dupstr(lua_tostring(S, 2));
  lua_pushinteger(S, ++nW);
  return 1;
}
static int m_zw_poll(lua_State *S) {
  lua_newtable(S);
  int j = 0;
  api(9);
  for (int i = 0; i < nW; i++) {
    double x = 0;
    if (fsVarsZVarGet(W[i].z, uNumber, &x) != FS_VAR_ERROR_NONE) continue;
    if (!W[i].init) { W[i].last = x; W[i].init = 1; continue; }
    if (same(x, W[i].last)) continue;
    lua_pushinteger(S, i + 1); lua_rawseti(S, -2, ++j);
    lua_pushnumber(S, x); lua_rawseti(S, -2, ++j);
    lua_pushnumber(S, W[i].last); lua_rawseti(S, -2, ++j);
    W[i].last = x;
  }
  api(0);
  return 1;
}
static int m_rd_add(lua_State *S) {
  RD = grow(RD, &capRD, nRD + 1);
  Rd &r = RD[nRD];
  memset(&r, 0, sizeof(r));
  r.h = inum(S, 1);
  r.elem = inum(S, 2); if (r.elem < 0) r.elem = 0;
  r.isE = (unsigned char)lua_toboolean(S, 3);
  r.id = inum(S, 4);
  r.u = (FsUnitId)inum(S, 5);
  int pt = lua_type(S, 6);
  if (pt == LUA_TNUMBER) {
    r.hasP = 1;
    r.pv.type = FsVarParamTypeInteger;
    r.pv.intValue = (unsigned int)lua_tointeger(S, 6);
  } else if (pt == LUA_TSTRING) {
    r.hasP = 1;
    r.pstr = dupstr(lua_tostring(S, 6));
    r.pv.type = FsVarParamTypeString;
    r.pv.stringValue = r.pstr;
  }
  r.sc = lua_isnumber(S, 7) ? lua_tonumber(S, 7) : 1.0;
  r.of = lua_isnumber(S, 8) ? lua_tonumber(S, 8) : 0.0;
  r.key = dupstr(lua_tostring(S, 9));
  lua_pushinteger(S, ++nRD);
  return 1;
}
static int m_rd_run(lua_State *S) {
  FsVarParamArray pa;
  api(1);
  for (int i = 0; i < nRD; i++) {
    Rd &r = RD[i];
    double v = 0;
    FsVarError err;
    if (r.isE) {
      err = fsVarsEVarGet(r.id, r.u, &v);
    } else {
      pa.size = r.hasP ? 1 : 0;
      pa.array = r.hasP ? &r.pv : nullptr;
      err = fsVarsAVarGet(r.id, r.u, pa, &v);
    }
    if (err != FS_VAR_ERROR_NONE) continue;
    if (!(v == v) || v >= 1e9 || v <= -1e9) {
      rdNonFinite++;
      if (!r.warned) {
        r.warned = 1;
        lg("non-finite SimVar read on %s (%.6g): replaced", r.key ? r.key : "?", v);
      }
      v = r.hasLast ? r.last : 0.0;
    } else {
      r.last = v;
      r.hasLast = 1;
    }
    tu154_store_elem_set(r.h, r.elem, v * r.sc + r.of);
  }
  api(0);
  lua_pushinteger(S, rdNonFinite);
  return 1;
}
static inline bool is_exact_int(double x) {
  return x > -1e15 && x < 1e15 && (double)(long long)x == x;
}
static inline bool exp_changed(double v, double last, bool hasHold) {
  if (same(v, last)) return false;
  if (hasHold || is_exact_int(v) || is_exact_int(last)) return true;
  double d = v - last;
  return d > 1e-4 || d < -1e-4;
}
static int m_exp_add(lua_State *S) {
  X = grow(X, &capX, nX + 1);
  Exp &e = X[nX];
  e.h = inum(S, 1); e.elem = inum(S, 2) < 0 ? 0 : inum(S, 2); e.z = inum(S, 3); e.twoway = (unsigned char)lua_toboolean(S, 4);
  e.hold = num(S, 5); e.rep = e.hold < 0; if (e.rep) e.hold = -e.hold;
  e.last = e.held = e.raw = 0; e.tHold = e.tEdge = -1e9; e.valid = 0; e.pend = 0; e.want = 0; e.name = dupstr(lua_tostring(S, 6));
  lua_pushinteger(S, ++nX);
  return 1;
}
static int m_exp_run(lua_State *S) {
  double now = num(S, 1);
  int budget = lua_isnumber(S, 2) ? (int)lua_tointeger(S, 2) : -1, fresh = 0, n = 0;
  api(7);
  for (int i = 0; i < nX; i++) {
    Exp &e = X[i];
    if (!e.valid) { if (budget >= 0 && fresh >= budget) continue; fresh++; }
    double v;
    if (!tu154_store_elem_get(e.h, e.elem, &v)) continue;
    if (e.hold > 0) {
      double raw = v;
      bool edge = raw != 0 && e.raw == 0;
      if (raw != 0) { e.held = raw; e.tHold = now; }
      const double MINHI = 0.13;
      bool shortHi = e.rep && e.valid && e.last != 0 && now - e.tEdge < MINHI;
      if (e.pend) { v = e.held; e.pend = 0; e.tHold = now; }
      else if (edge && e.valid && e.last != 0) { if (shortHi) { v = e.held; e.want = 1; } else { v = 0; e.pend = 1; e.want = 0; } }
      else if (e.want && !shortHi && e.valid && e.last != 0) { v = 0; e.pend = 1; e.want = 0; }
      else if (e.rep && raw != 0 && e.valid && e.last != 0 && now - e.tEdge >= (e.hold > MINHI ? e.hold : MINHI)) { v = 0; e.pend = 1; }
      else if (raw == 0 && (now - e.tHold < e.hold || shortHi)) v = e.held;
      e.raw = raw;
      if (v != 0 && e.last == 0) e.tEdge = now;
    }
    if (!e.valid || exp_changed(v, e.last, e.hold > 0)) { fsVarsZVarSet(e.z, uNumber, v); e.last = v; e.valid = 1; n++; }
  }
  api(0);
  lua_pushinteger(S, n);
  return 1;
}
static int m_imp_run(lua_State *S) {
  int want = lua_toboolean(S, 1), n = 0, j = 0;
  if (want) lua_newtable(S);
  api(8);
  for (int i = 0; i < nX; i++) {
    Exp &e = X[i];
    double x;
    if (!e.twoway || !e.valid) continue;
    if (fsVarsZVarGet(e.z, uNumber, &x) != FS_VAR_ERROR_NONE || same(x, e.last)) continue;
    tu154_store_elem_set(e.h, e.elem, x);
    e.last = x;
    n++;
    if (want) {
      lua_pushinteger(S, e.h); lua_rawseti(S, -2, ++j);
      lua_pushinteger(S, e.elem); lua_rawseti(S, -2, ++j);
      lua_pushnumber(S, x); lua_rawseti(S, -2, ++j);
    }
  }
  api(0);
  lua_pushinteger(S, n);
  if (want) { lua_insert(S, -2); return 2; }
  return 1;
}
static int m_rt(lua_State *S) { rtFrame = num(S, 1); rtErrors = num(S, 2); rtState = num(S, 3); rtSound = num(S, 4); return 0; }
static int m_log(lua_State *S) { const char *s = lua_tostring(S, 1); if (s) lg("%s", s); return 0; }
static int m_clock(lua_State *S) { lua_pushnumber(S, now_s() - T0); return 1; }
static int m_name(lua_State *S) { lua_pushstring(S, tu154_store_name(inum(S, 1))); return 1; }
static int m_mark(lua_State *S) { mark(num(S, 1)); return 0; }
static int m_locator(lua_State *S) { locator = inum(S, 1) < 0 ? 0 : inum(S, 1); return 0; }
static int m_pkget(lua_State *S);
static int m_traffic_req(lua_State *S) {
  if (!hSC || !scOk) { lua_pushboolean(S, 0); return 1; }
  if (!trDefined) {
    SimConnect_AddToDataDefinition(hSC, SC_DEF_TRAFFIC, "PLANE LATITUDE", "degrees", SIMCONNECT_DATATYPE_FLOAT64, 0, SIMCONNECT_UNUSED);
    SimConnect_AddToDataDefinition(hSC, SC_DEF_TRAFFIC, "PLANE LONGITUDE", "degrees", SIMCONNECT_DATATYPE_FLOAT64, 0, SIMCONNECT_UNUSED);
    SimConnect_AddToDataDefinition(hSC, SC_DEF_TRAFFIC, "PLANE ALTITUDE", "meters", SIMCONNECT_DATATYPE_FLOAT64, 0, SIMCONNECT_UNUSED);
    SimConnect_AddToDataDefinition(hSC, SC_DEF_TRAFFIC, "SIM ON GROUND", "bool", SIMCONNECT_DATATYPE_FLOAT64, 0, SIMCONNECT_UNUSED);
    trDefined = true;
  }
  double r = num(S, 1); if (r <= 0) r = 74080;
  lua_pushboolean(S, SimConnect_RequestDataOnSimObjectType(hSC, SC_REQ_TRAFFIC, SC_DEF_TRAFFIC, (DWORD)r, SIMCONNECT_SIMOBJECT_TYPE_AIRCRAFT) == S_OK);
  return 1;
}
static int m_traffic(lua_State *S) {
  lua_pushinteger(S, trSeq);
  lua_createtable(S, trReadyN, 0);
  for (int i = 0; i < trReadyN; i++) {
    lua_createtable(S, 5, 0);
    lua_pushnumber(S, (double)trReadyObj[i]); lua_rawseti(S, -2, 1);
    for (int k = 0; k < 4; k++) { lua_pushnumber(S, trReady[i * 4 + k]); lua_rawseti(S, -2, k + 2); }
    lua_rawseti(S, -2, i + 1);
  }
  return 2;
}
static int m_gate(lua_State *S) { lua_pushinteger(S, gate); lua_pushinteger(S, flowLast); lua_pushinteger(S, flowSeq); return 3; }
// KLN 90B navdata: the panel gauge's TU154_KLN.js answers the KLN's requests from the game's facility database.
#define KB_N 64
static char *kbQ[KB_N];
static unsigned kbLen[KB_N];
static int kbHead = 0, kbTail = 0, kbDrops = 0;
static size_t kbBytes = 0;
static bool kbReg = false;
static void kb_cb(const char *buf, unsigned int size, void *) {
  if (!buf || size == 0) return;
  unsigned n = 0;
  while (n < size && buf[n]) n++;  // the JS string arrives with its NUL
  int next = (kbTail + 1) % KB_N;
  if (n == 0 || n > (4u << 20) || next == kbHead || kbBytes + n > (16u << 20)) { kbDrops++; return; }
  char *p = (char *)malloc(n);
  if (!p) { kbDrops++; return; }
  memcpy(p, buf, n);
  kbQ[kbTail] = p; kbLen[kbTail] = n; kbTail = next; kbBytes += n;
}
static int m_bus_poll(lua_State *S) {
  if (kbHead == kbTail) return 0;
  char *p = kbQ[kbHead]; unsigned n = kbLen[kbHead];
  kbQ[kbHead] = nullptr; kbHead = (kbHead + 1) % KB_N; kbBytes -= n;
  lua_pushlstring(S, p, n);
  free(p);
  return 1;
}
static int m_bus_send(lua_State *S) {
  size_t n = 0;
  const char *m = luaL_checklstring(S, 1, &n);
  if (!kbReg) {
    kbReg = fsCommBusRegister("TU154_KLN_DB", kb_cb, nullptr);
    lg("KLN navdata bus: TU154_KLN_DB %s", kbReg ? "registered" : "NOT registered");
  }
  lua_pushboolean(S, fsCommBusCall("TU154_KLN_ASK", m, (unsigned)n + 1, FsCommBusBroadcast_JS));
  return 1;
}
static int m_bus_stats(lua_State *S) { lua_pushinteger(S, (kbTail - kbHead + KB_N) % KB_N); lua_pushinteger(S, kbDrops); return 2; }
static const luaL_Reg msfslib[] = {
  {"unit", m_unit}, {"avar", m_avar}, {"aget", m_aget}, {"aset", m_aset}, {"evar", m_evar}, {"eget", m_eget},
  {"lvar", m_lvar}, {"lget", m_lget},
  {"zvar", m_zvar}, {"zget", m_zget}, {"zset", m_zset}, {"key", m_key}, {"keywatch", m_keywatch}, {"keys", m_keys},
  {"zw_add", m_zw_add}, {"zw_poll", m_zw_poll}, {"rd_add", m_rd_add}, {"rd_run", m_rd_run},
  {"exp_add", m_exp_add}, {"exp_run", m_exp_run}, {"imp_run", m_imp_run},
  {"rt", m_rt}, {"log", m_log}, {"clock", m_clock}, {"name", m_name}, {"mark", m_mark}, {"locator", m_locator},
  {"gate", m_gate}, {"pkget", m_pkget}, {"traffic_req", m_traffic_req}, {"traffic", m_traffic},
  {"bus_poll", m_bus_poll}, {"bus_send", m_bus_send}, {"bus_stats", m_bus_stats},
  {nullptr, nullptr}
};
// Roots & log rotation
static bool readable(const char *p) { FILE *f = fopen(p, "rb"); if (f) fclose(f); return f != nullptr; }
// Create a directory including its final component (the module's CWD is the package root, so "./work/" is <pkg>/work).
static void make_dir(const char *p) {
  char buf[128];
  snprintf(buf, sizeof(buf), "%s", p);
  for (char *c = buf + 1; *c; c++) {
    if (*c == '/' || *c == '\\') {
      char save = *c; *c = 0;
      if (*buf && buf[strlen(buf) - 1] != ':') mkdir(buf, 0777);
      *c = save;
    }
  }
  mkdir(buf, 0777);
}
static void probe_roots() {
  static const char *PKG[] = { "./", ".\\", nullptr }, *WK[] = { "./work/", ".\\work\\", "/work/", nullptr };
  char p[300];
  for (int i = 0; PKG[i] && !pkgRoot[0]; i++) {
    snprintf(p, sizeof(p), "%s%s/probe.txt", PKG[i], rtRoot);
    if (PKG[i][1] == '\\') for (char *c = p; *c; c++) if (*c == '/') *c = '\\';
    if (readable(p)) strcpy(pkgRoot, PKG[i]);
  }
  for (int i = 0; WK[i] && !workRoot[0]; i++) {
    make_dir(WK[i]);
    snprintf(p, sizeof(p), "%stu154_probe.txt", WK[i]);
    FILE *f = fopen(p, "wb");
    if (f) { fputs("tu154", f); fclose(f); if (readable(p)) strcpy(workRoot, WK[i]); }
  }
  if (!workRoot[0] && pkgRoot[0]) strcpy(workRoot, pkgRoot);  // last resort: the package root itself
}
#define LOG_KEEP 3
static bool log_rotate() {
  char a[96], b[96];
  bool curMoved = true;
  for (int i = LOG_KEEP - 1; i >= 0; i--) {
    if (i == 0) snprintf(a, sizeof(a), "%stu154_systems.log", workRoot);
    else snprintf(a, sizeof(a), "%stu154_systems.prev%d.log", workRoot, i);
    snprintf(b, sizeof(b), "%stu154_systems.prev%d.log", workRoot, i + 1);
    if (!readable(a)) continue;
    remove(b);
    bool ok = rename(a, b) == 0;
    if (i == 0) curMoved = ok;
  }
  return curMoved;
}
static void log_flush() {
  if (!logLen && !logLost) return;
  if (!workRoot[0]) return;
  if (!LOG) {
    char p[64];
    snprintf(p, sizeof(p), "%stu154_systems.log", workRoot);
    bool fresh = logOpenedOnce || log_rotate();
    LOG = fopen(p, logOpenedOnce ? "a" : (fresh ? "w" : "a"));
    if (LOG && !logOpenedOnce && !fresh) fputs("\n[===== new sim start =====]\n", LOG);
    logOpenedOnce = true;
    if (!LOG) { logLen = 0; return; }
  }
  if (logLen) fwrite(logBuf, 1, logLen, LOG);
  if (logLost) { fprintf(LOG, "[log buffer full: %ld lines lost]\n", logLost); logLost = 0; }
  fflush(LOG);
  logLen = 0;
}
// Asynchronous fsIO prefetch
#define PK_PARALLEL 32
#define PK_STALL_S 5.0
#define PK_FILE_S 10.0
#define PK_MAX_BYTES (48 << 20)
enum { PK_QUEUED = 0, PK_OPENING, PK_OPENED, PK_READING, PK_READ, PK_READY, PK_FAILED };
struct PEnt { char *rel; char *key; int size, got; char *buf; unsigned char st, readOut, openWait, tries; FsIOFile f; double t0, retryAt; };
static PEnt *PE = nullptr;
static int nPE = 0, capPE = 0, peNext = 0, peBusy = 0, peReady = 0, peFailed = 0;
static int packState = 0;
static unsigned packGen = 1;
static double packT = 0, packStartWall = 0, packLastProgress = 0, packLastFlush = 0;
static long packBytes = 0;
static int *PH = nullptr; static int capPH = 0;
static char **ZK = nullptr; static int nZK = 0, capZK = 0;
static bool zk_has(const char *k) { for (int i = 0; i < nZK; i++) if (!strcmp(ZK[i], k)) return true; return false; }
static unsigned fnv(const char *s) { unsigned h = 2166136261u; for (; *s; s++) h = (h ^ (unsigned char)*s) * 16777619u; return h; }
static void key_norm(const char *in, char *out, size_t cap) {
  size_t j = 0;
  for (size_t i = 0; in[i] && j + 1 < cap; i++) {
    char c = in[i] == '\\' ? '/' : in[i];
    if (c >= 'A' && c <= 'Z') c = (char)(c - 'A' + 'a');
    if (c == '/' && (j == 0 || out[j - 1] == '/')) continue;
    if (c == '.' && (j == 0 || out[j - 1] == '/') && (in[i + 1] == '/' || in[i + 1] == '\\')) { i++; continue; }
    out[j++] = c;
  }
  out[j] = 0;
}
static void *pk_ud(int i) { return (void *)(size_t)((packGen << 16) | (unsigned)(i + 1)); }
static int pk_index(void *ud) { size_t v = (size_t)ud; if ((v >> 16) != (packGen & 0xFFFF)) return -1; int i = (int)(v & 0xFFFF) - 1; return i >= 0 && i < nPE ? i : -1; }
static void pk_open_cb(FsIOFile, void *ud) { int i = pk_index(ud); if (i >= 0 && PE[i].st == PK_OPENING) { PE[i].st = PK_OPENED; PE[i].openWait = 1; } }
static void pk_read_cb(FsIOFile, char *, int, int n, void *ud) { int i = pk_index(ud); if (i >= 0) { PE[i].readOut = 0; if (PE[i].st == PK_READING) { PE[i].got = n; PE[i].st = PK_READ; } } }
static int pk_add(const char *rel, int size) {
  PE = grow(PE, &capPE, nPE + 1);
  PEnt &e = PE[nPE];
  memset(&e, 0, sizeof(e));
  e.f = FS_IO_ERROR_FILE;
  e.rel = dupstr(rel); e.size = size;
  char k[400]; key_norm(rel, k, sizeof(k)); e.key = dupstr(k);
  return nPE++;
}
static void pk_index_build() {
  capPH = 1; while (capPH < nPE * 2 + 2) capPH <<= 1;
  PH = (int *)calloc((size_t)capPH, sizeof(int));
  if (!PH) { capPH = 0; return; }
  for (int i = 1; i < nPE; i++) {
    unsigned h = fnv(PE[i].key) & (unsigned)(capPH - 1);
    while (PH[h]) h = (h + 1) & (unsigned)(capPH - 1);
    PH[h] = i + 1;
  }
}
static int pk_find(const char *k) {
  if (!PH) return -1;
  unsigned h = fnv(k) & (unsigned)(capPH - 1);
  while (PH[h]) { if (!strcmp(PE[PH[h] - 1].key, k)) return PH[h] - 1; h = (h + 1) & (unsigned)(capPH - 1); }
  return -1;
}
static void pk_fail(PEnt &e, const char *why) {
  if (e.st != PK_FAILED) { peFailed++; if (peFailed <= 10) lg("prefetch: %s failed (%s); C library fallback", e.rel, why); }
  if (e.st >= PK_OPENING && e.st <= PK_READ) peBusy--;
  e.st = PK_FAILED;
}
static void pk_retry_or_fail(PEnt &e, const char *why, bool retryable, double wallNow) {
  if (e.st >= PK_OPENING && e.st <= PK_READ) peBusy--;
  bool pending = e.st == PK_OPENING || e.readOut;
  e.st = PK_QUEUED;
  if (!pending && e.f != FS_IO_ERROR_FILE && e.f != 0) fsIOClose(e.f);
  e.f = FS_IO_ERROR_FILE;
  if (e.buf && !e.readOut) free(e.buf);
  e.buf = nullptr;
  e.got = 0; e.readOut = 0; e.openWait = 0;
  if (retryable && e.tries < 5) {
    e.tries++;
    e.retryAt = wallNow + 0.20 * (double)e.tries;
    packLastProgress = wallNow;
    lg("prefetch: %s %s; retry %d", e.rel, why, (int)e.tries);
    return;
  }
  pk_fail(e, why);
}
static void pk_reset() {
  for (int i = 0; i < nPE; i++) {
    // a file opened but not yet read (hot reload mid-prefetch) is closed; one with a read or open still pending is left to the IO layer (its callback is ignored through packGen)
    if (PE[i].st == PK_OPENED && PE[i].f != FS_IO_ERROR_FILE && PE[i].f != 0) fsIOClose(PE[i].f);
    if (!PE[i].readOut) free(PE[i].buf);
    free(PE[i].rel); free(PE[i].key);
  }
  free(PE); PE = nullptr; nPE = capPE = 0; free(PH); PH = nullptr; capPH = 0;
  peNext = peBusy = peReady = peFailed = 0; packState = 0; packBytes = 0; packGen++;
}
static void pk_start(int i) {
  PEnt &e = PE[i];
  if (i > 0 && e.size == 0) {  // listed as empty in the manifest: nothing to open
    e.buf = (char *)calloc(1, 1); e.got = 0; e.st = e.buf ? PK_READY : PK_FAILED;
    if (e.buf) peReady++; else peFailed++;
    packLastProgress = now_s();
    return;
  }
  char p[420];
  snprintf(p, sizeof(p), "./%s/%s", rtRoot, e.rel);
  e.st = PK_OPENING; e.t0 = now_s(); e.openWait = 0; peBusy++;
  e.f = fsIOOpen(p, FsIOOpenFlag_RDONLY, pk_open_cb, pk_ud(i));
  if (e.f == FS_IO_ERROR_FILE) pk_fail(e, "fsIOOpen refused");
}
static void pk_begin() {
  pk_reset();
  pk_add("lua/manifest.txt", -1);
  packState = 1; packT = 0; packStartWall = packLastProgress = packLastFlush = now_s();
  pk_start(0);
}
static void pk_manifest() {
  PEnt &m = PE[0];
  char *s = m.buf, *end = m.buf + m.got;
  int n = 0;
  while (s < end) {
    char *nl = (char *)memchr(s, '\n', (size_t)(end - s)); if (!nl) nl = end;
    char *tab = (char *)memchr(s, '\t', (size_t)(nl - s));
    if (tab) {
      char rel[400]; size_t len = (size_t)(nl - tab - 1); if (len && tab[len] == '\r') len--;
      if (len > 0 && len < sizeof(rel)) {
        memcpy(rel, tab + 1, len); rel[len] = 0;
        int i = pk_add(rel, atoi(s)); n++;
        if (PE[i].size == 0 && !zk_has(PE[i].key)) { ZK = grow(ZK, &capZK, nZK + 1); ZK[nZK++] = dupstr(PE[i].key); }
      }
    }
    s = nl + 1;
  }
  pk_index_build();
  peNext = 1; packState = 2; packLastProgress = now_s();
  lg("prefetch: manifest read (%d files)", n);
}
static void pk_pump(double dt) {
  double wallNow = now_s();
  if (dt > 0) packT += dt;
  for (int i = 0; i < nPE; i++) {
    PEnt &e = PE[i];
    if (e.st < PK_OPENING || e.st > PK_READ) continue;
    if (e.st == PK_OPENED) {
      if (e.openWait) { e.openWait = 0; continue; }  // wait one pump tick after open callback before reading
      if (fsIOHasError(e.f)) { pk_retry_or_fail(e, "open error", false, wallNow); continue; }
      unsigned long long sz = fsIOGetFileSize(e.f);
      if (sz > PK_MAX_BYTES) { pk_retry_or_fail(e, "too large", false, wallNow); continue; }
      e.size = (int)sz;
      e.buf = (char *)malloc(sz + 1);
      if (!e.buf) { pk_retry_or_fail(e, "no memory", false, wallNow); continue; }
      e.buf[sz] = 0;
      if (sz == 0) { fsIOClose(e.f); e.f = FS_IO_ERROR_FILE; e.got = 0; e.st = PK_READY; peBusy--; peReady++; packLastProgress = wallNow; continue; }
      e.st = PK_READING; e.readOut = 1;
      FsIOErr rc = fsIORead(e.f, e.buf, 0, (int)sz, pk_read_cb, pk_ud(i));
      if (rc != FsIOErr_Success) {
        char why[80]; snprintf(why, sizeof(why), "fsIORead refused (%u)", (unsigned)rc);
        e.readOut = 0;
        pk_retry_or_fail(e, why, true, wallNow);
        continue;
      }
    }
    if (e.st == PK_READ) {
      fsIOClose(e.f); e.f = FS_IO_ERROR_FILE;
      if (e.got != e.size) { pk_retry_or_fail(e, "short read", true, wallNow); continue; }
      e.st = PK_READY; peBusy--; peReady++; packBytes += e.size; packLastProgress = wallNow;
      if (i == 0) pk_manifest();
      continue;
    }
    if (wallNow - e.t0 > PK_FILE_S) pk_retry_or_fail(e, "timeout", true, wallNow);
  }
  if (packState == 1 && PE[0].st == PK_FAILED) { packState = 4; lg("prefetch: no manifest; C library reads"); return; }
  while (packState == 2 && peBusy < PK_PARALLEL && peNext < nPE) pk_start(peNext++);
  for (int i = 1; (packState == 1 || packState == 2) && peBusy < PK_PARALLEL && i < nPE; i++) {
    PEnt &e = PE[i];
    if (e.st == PK_QUEUED && e.tries > 0 && wallNow >= e.retryAt) pk_start(i);
  }
  if (packState == 1 && PE[0].st == PK_QUEUED && PE[0].tries > 0 && wallNow >= PE[0].retryAt) pk_start(0);
  if (packState == 2 && peNext >= nPE && peBusy == 0) {
    bool pending = false;
    for (int i = 1; i < nPE; i++) if (PE[i].st == PK_QUEUED) { pending = true; break; }
    if (pending) return;
    packState = 3;
    lg("prefetch: %d files, %.2f MB in memory (%d failed) after %.2f s", peReady - 1, packBytes / 1048576.0, peFailed, wallNow - packStartWall);
    log_flush();
    packLastFlush = wallNow;
  } else if (wallNow - packLastProgress > PK_STALL_S) {
    lg("prefetch: stalled (%d of %d files ready); C library fallback", peReady, nPE);
    for (int i = 0; i < nPE; i++) if (PE[i].st < PK_READY) { if (PE[i].st >= PK_OPENING) pk_fail(PE[i], "stalled"); else PE[i].st = PK_FAILED; }
    packState = PH ? 3 : 4;
    log_flush();
    packLastFlush = wallNow;
  }
  if (logLen > 0 && wallNow - packLastFlush >= LOG_FLUSH_S) { log_flush(); packLastFlush = wallNow; }
}
static void pk_drop() {
  if (packState != 3) return;
  lg("prefetch: %d files released from memory after load", peReady > 0 ? peReady - 1 : 0);
  pk_reset();
  packState = 4;
}
static int m_pkget(lua_State *S) {
  const char *p = lua_tostring(S, 1);
  if (!p) { lua_pushnil(S); return 1; }
  char pre[220]; snprintf(pre, sizeof(pre), "/pkg/%s/", rtRoot);
  size_t n = strlen(pre);
  if (strncasecmp(p, pre, n) != 0) { lua_pushnil(S); return 1; }
  char k[400]; key_norm(p + n, k, sizeof(k));
  if (zk_has(k)) { lua_pushlstring(S, "", 0); return 1; }  // empty file, also after the prefetch is released
  if (packState != 3 || !PH) { lua_pushnil(S); return 1; }
  size_t pl = strlen(p);
  if (strstr(k, "..") || (pl && (p[pl - 1] == '.' || p[pl - 1] == ' '))) { lua_pushnil(S); return 1; }
  int i = pk_find(k);
  if (i < 0) {
    size_t kl = strlen(k);
    for (int j = 1; j < nPE; j++) if (!strncmp(PE[j].key, k, kl) && PE[j].key[kl] == '/') { lua_pushnil(S); return 1; }
    lua_pushboolean(S, 0); return 1;
  }
  if (PE[i].st != PK_READY) { lua_pushnil(S); return 1; }
  lua_pushlstring(S, PE[i].buf, (size_t)PE[i].got);
  return 1;
}
// Lua invocations & liveness
static int call(int nargs, const char *what) {
  int base = lua_gettop(L) - nargs;
  lua_rawgeti(L, LUA_REGISTRYINDEX, refTrace);
  lua_insert(L, base);
  int rc = lua_pcall(L, nargs, 0, base);
  if (rc != 0) {
    cErrors++;
    if (cErrors <= 20) lg("ERROR in %s: %s", what, lua_tostring(L, -1) ? lua_tostring(L, -1) : "?");
    lua_pop(L, 1);
  }
  lua_remove(L, base);
  return rc;
}
static double wr[9];
static void wr_reset() { for (int i = 0; i < 9; i++) wr[i] = -12345.678; }
static void zput(int i, FsZVarId z, double v) { if (z >= 0 && wr[i] != v) { fsVarsZVarSet(z, uNumber, v); wr[i] = v; } }
static double shownState() { if (!sysOn) return 0; if (rtState == 3) return 3; if (gate != G_RUN) return 4; return L ? rtState : 1; }
static void write_rt(double ms) {
  double st = shownState();
  bool run = st == 2;
  if (!run || locator >= 1 || (frameNo % 15) == 1) {
    zput(0, zMs, run ? (ms > 0.001 ? ms : 0.001) : 0);
    zput(1, zFrame, run ? rtFrame : 0);
  }
  zput(2, zState, st);
  zput(3, zErrors, rtErrors + cErrors);
  zput(4, zSound, run ? rtSound : 0);
  zput(5, zGate, gate);
  zput(6, zFlow, flowLast);
  zput(7, zFlows, flowSeq);
  zput(8, zRuns, runEntries);
}
static void register_rt_vars() {
  zMs = fsVarsRegisterZVar("TU_RT_ms"); zFrame = fsVarsRegisterZVar("TU_RT_frame"); zState = fsVarsRegisterZVar("TU_RT_state");
  zErrors = fsVarsRegisterZVar("TU_RT_errors"); zSound = fsVarsRegisterZVar("TU_RT_sound");
  zWhere = fsVarsRegisterZVar("TU_RT_where"); zLast = fsVarsRegisterZVar("TU_RT_last"); zCalls = fsVarsRegisterZVar("TU_RT_calls");
  zPend = fsVarsRegisterZVar("TU_RT_pend"); zApi = fsVarsRegisterZVar("TU_RT_api"); zGc = fsVarsRegisterZVar("TU_RT_gc");
  zHeap = fsVarsRegisterZVar("TU_RT_heap"); zMem = fsVarsRegisterZVar("TU_RT_mem");
  zGate = fsVarsRegisterZVar("TU_RT_gate"); zFlow = fsVarsRegisterZVar("TU_RT_flow"); zFlows = fsVarsRegisterZVar("TU_RT_flows");
  zRuns = fsVarsRegisterZVar("TU_RT_runs"); zHold = fsVarsRegisterZVar("TU_RT_hold"); zFatal = fsVarsRegisterZVar("TU_RT_fatal");
  zReload = fsVarsRegisterZVar("TU_RT_reload");
  wr_reset(); lastMark = -1;
}
static void on_fatal(const char *msg) {
  lg("FATAL: %s (Lua heap %.1f MB, peak %.1f; WASM %.1f MB; frame %.0f; where %.0f)",
     msg ? msg : "?", tu154_mem_now() / 1048576.0, tu154_mem_peak() / 1048576.0,
     __builtin_wasm_memory_size(0) * 65536.0 / 1048576.0, rtFrame, lastMark);
  log_flush();
  if (zFatal >= 0) fsVarsZVarSet(zFatal, uNumber, 1);
}
static int lua_panic_fatal(lua_State *S) {
  tu154_fatal(S, lua_tostring(S, -1) ? lua_tostring(S, -1) : "Lua panic (unprotected error)");
  return 0;
}
// MSFS callbacks
extern "C" MSFS_CALLBACK void module_init(void) {
  T0 = now_s();
  flowRegistered = fsFlowRegister(onFlow, nullptr);
  lg("tu154 systems runtime %s: module_init; flow events %s", BUILD_ID, flowRegistered ? "registered" : "NOT registered");
  sc_open();
}
extern "C" MSFS_CALLBACK void module_deinit(void) {
  if (flowRegistered) fsFlowUnregisterAll();
  if (kbReg) fsCommBusUnregisterAll();
  kbReg = false;
  while (kbHead != kbTail) { free(kbQ[kbHead]); kbQ[kbHead] = nullptr; kbHead = (kbHead + 1) % KB_N; }
  kbBytes = 0;
  flowRegistered = false;
  if (hSC) { SimConnect_Close(hSC); hSC = 0; scOk = false; }
  lg("module_deinit");
  log_flush();
  if (LOG) { fclose(LOG); LOG = nullptr; }
}
extern "C" char __data_end, __heap_base;
extern "C" MSFS_CALLBACK int TU154_abi(int which) {
  volatile char here = 0;
  switch (which) {
    case 0: return (int)sizeof(FsVarParamVariant);
    case 1: return (int)offsetof(FsVarParamVariant, intValue);
    case 2: return (int)sizeof(FsVarParamArray);
    case 3: return (int)offsetof(FsVarParamArray, array);
    case 4: return (int)(size_t)&__data_end;
    case 5: return (int)(size_t)&__heap_base;
    case 6: return (int)(size_t)&here;
  }
  return -1;
}
static void sys_shutdown(const char *why, bool quick) {
  mark(22);
  if (L) {
    lua_getglobal(L, "TU154_shutdown");
    if (lua_isfunction(L, -1)) { lua_pushboolean(L, quick); call(1, "TU154_shutdown"); } else lua_pop(L, 1);
    L_for_gc = nullptr; lua_close(L); L = nullptr;
  }
  fsEventsUnregisterKeyEventHandler(onKey, nullptr);
  consuming = false; nLatch = 0;
  sc_owner(false, why);
  tu154_store_reset();
  for (int i = 0; i < nX; i++) free(X[i].name);
  for (int i = 0; i < nW; i++) free(W[i].name);
  for (int i = 0; i < nRD; i++) { free(RD[i].pstr); free(RD[i].key); }
  free(X); X = nullptr; nX = capX = 0;
  free(W); W = nullptr; nW = capW = 0;
  free(RD); RD = nullptr; nRD = capRD = 0; rdNonFinite = 0;
  // KLN navdata messages still queued belong to the Lua state just closed
  while (kbHead != kbTail) { free(kbQ[kbHead]); kbQ[kbHead] = nullptr; kbHead = (kbHead + 1) % KB_N; }
  kbBytes = 0;
  pk_reset();
  refFrame = refTrace = LUA_NOREF;
  memset(watchBits, 0, sizeof(watchBits)); rHead = rCount = 0; memset(echo, 0, sizeof(echo));
  rtState = 0; rtFrame = 0; rtSound = 0;
  lg("system stopped (%s) after %.0f s", why, now_s() - T0);
  log_flush();
}
static void gate_set(int g, const char *why) {
  if (g == gate) return;
  lg("gate %s -> %s (%s)", GATE_NAME[gate], GATE_NAME[g], why);
  gate = g;
  if (g == G_SETTLE) settleT = 0;
  if (g == G_HOLD) { holdT = 0; calmT = 0; log_flush(); }
  if (g == G_WAIT) waitT = 0;
  if (g == G_RUN) { runEntered = true; runEntries++; }
}
static void sys_boot() {
  sysOn = true; otherWarn = 0;
  if (T0 == 0) T0 = now_s();
  uNumber = fsVarsGetUnitId("number"); uBool = fsVarsGetUnitId("bool"); uFeet = fsVarsGetUnitId("feet");
  uSeconds = fsVarsGetUnitId("seconds"); uPounds = fsVarsGetUnitId("pounds");
  register_rt_vars();
  aPause = fsVarsGetAVarId("IS IN ACTIVE PAUSE"); aCamera = fsVarsGetAVarId("CAMERA STATE");
  aOnGround = fsVarsGetAVarId("SIM ON GROUND"); aAlt = fsVarsGetAVarId("PLANE ALTITUDE");
  aTankLb = fsVarsGetAVarId("FUELSYSTEM TANK WEIGHT");
  eSimTime = fsVarsGetEVarId("SIMULATION TIME"); simTimeLast = -1; simStallT = 0; freezeOn = false;
  if (!flowRegistered) flowRegistered = fsFlowRegister(onFlow, nullptr);
  waitT = settleT = holdT = calmT = 0; lastOnGround = -1; killHeld = false; runEntered = false;
  flowSeqSeen = flowSeq;
  flowHolding = flowSeq > 0 && flowIsHold(flowLast) && !flowHoldReleased;
  gate = flowHolding ? G_HOLD : flowSeq > 0 ? G_SETTLE : G_WAIT;
  rtState = 0; rtFrame = 0; rtSound = 0;
  write_rt(0);
  fsEventsRegisterKeyEventHandler(onKey, nullptr);
}
extern "C" MSFS_CALLBACK bool TU154SYS_system_init(FsContext ctx, sSystemInstallData *pInstallData) {
  calls(); mark(21);
  if (sysOn) {
    lg("system_init restarting runtime for new context %llx", (unsigned long long)ctx);
    sys_shutdown("second init", true);
  }
  sysCtx = ctx;
  if (pInstallData && pInstallData->parameterString) {
    const char *s = strstr(pInstallData->parameterString, "tu154rt=");
    if (s) {
      s += 8;
      size_t n = strcspn(s, " ,;\"");
      if (n > 0 && n < sizeof(rtRoot)) { memcpy(rtRoot, s, n); rtRoot[n] = 0; }
    }
  }
  sys_boot();
  lg("tu154 systems runtime %s: system_init ctx %llx; tu154rt=%s; gate %s",
     BUILD_ID, (unsigned long long)ctx, rtRoot, GATE_NAME[gate]);
  return true;
}
static void bridge_load() {
  mark(5);
  lg("bridge_load: new Lua state (heap %.1f MB, WASM %.1f MB)", tu154_mem_now() / 1048576.0, __builtin_wasm_memory_size(0) * 65536.0 / 1048576.0);
  L = tu154_newstate(); L_for_gc = L;
  if (!L) { rtState = 3; lg("STOP: no Lua state"); return; }
  tu154_fatal_hook = on_fatal; lua_atpanic(L, lua_panic_fatal);
  luaL_register(L, "msfs", msfslib); lua_pop(L, 1);
  lua_getglobal(L, "debug"); lua_getfield(L, -1, "traceback"); lua_remove(L, -2);
  refTrace = luaL_ref(L, LUA_REGISTRYINDEX);
  char pkg[256];
  snprintf(pkg, sizeof(pkg), "/pkg/%s", rtRoot);
  lua_pushstring(L, pkg); lua_setglobal(L, "TU154_PKG");
  lua_pushliteral(L, "/work/tu154"); lua_setglobal(L, "TU154_WORK");
  char bridge[300];
  snprintf(bridge, sizeof(bridge), "%s/lua/bridge.lua", pkg);
  int bi = -1;
  if (packState == 3) {
    char k[64]; key_norm("lua/bridge.lua", k, sizeof(k));
    bi = pk_find(k); if (bi >= 0 && PE[bi].st != PK_READY) bi = -1;
  }
  char chunk[310]; snprintf(chunk, sizeof(chunk), "@%s", bridge);
  lg("bridge_load: compiling bridge.lua (%s, %d bytes)", bi >= 0 ? "prefetched" : "C library", bi >= 0 ? PE[bi].got : -1);
  if ((bi >= 0 ? luaL_loadbuffer(L, PE[bi].buf, (size_t)PE[bi].got, chunk) : luaL_loadfile(L, bridge)) != 0) {
    lg("STOP: cannot load %s: %s", bridge, lua_tostring(L, -1));
    lua_pop(L, 1); rtState = 3; return;
  }
  lg("bridge_load: running bridge.lua");
  if (call(0, "bridge.lua") != 0) { rtState = 3; return; }
  lua_getglobal(L, "TU154_frame");
  refFrame = luaL_ref(L, LUA_REGISTRYINDEX);
  rtState = 1;
  lg("bridge loaded%s: Lua heap %.1f MB", bi >= 0 ? " (prefetched)" : "", tu154_mem_now() / 1048576.0);
}
static void run_reentry() {
  register_rt_vars();
  int moved = 0;
  for (int i = 0; i < nX; i++) { if (X[i].name) { FsZVarId z = fsVarsRegisterZVar(X[i].name); if (z != X[i].z) moved++; X[i].z = z; } X[i].valid = 0; }
  for (int i = 0; i < nW; i++) { if (W[i].name) { FsZVarId z = fsVarsRegisterZVar(W[i].name); if (z != W[i].z) moved++; W[i].z = z; } W[i].init = 0; }
  lg("RUN re-entry: %d L:1 exports and %d watched vars re-registered (%d changed)", nX, nW, moved);
}
static FsVarParamArray NOPARAM;
static double aread(FsAVarId id, FsUnitId u, double dflt) {
  double r = dflt;
  if (id < 0 || fsVarsAVarGet(id, u, NOPARAM, &r) != FS_VAR_ERROR_NONE) return dflt;
  return r;
}
static void active_pause_fuel(bool on) {
  if (aTankLb < 0 || uPounds < 0) return;
  bool entering = on && !freezeOn;
  if (on != freezeOn) { freezeOn = on; lg("active pause: tank fuel %s", on ? "held" : "released"); }
  if (!on) return;
  double lb[FREEZE_TANKS + 1], tot = 0, snapTot = 0; bool ok[FREEZE_TANKS + 1];
  FsVarParamVariant v[FREEZE_TANKS + 1]; FsVarParamArray pa[FREEZE_TANKS + 1];
  for (int n = 1; n <= FREEZE_TANKS; n++) {
    v[n].type = FsVarParamTypeInteger; v[n].intValue = (unsigned)n; pa[n].size = 1; pa[n].array = &v[n];
    lb[n] = 0; ok[n] = fsVarsAVarGet(aTankLb, uPounds, pa[n], &lb[n]) == FS_VAR_ERROR_NONE;
    if (ok[n]) { tot += lb[n]; snapTot += freezeLb[n]; }
  }
  if (entering || tot > snapTot + 5.0) {
    for (int n = 1; n <= FREEZE_TANKS; n++) freezeLb[n] = ok[n] ? lb[n] : -1;
    return;
  }
  for (int n = 1; n <= FREEZE_TANKS; n++) {
    if (ok[n] && freezeLb[n] >= 0 && (lb[n] < freezeLb[n] - 0.001 || lb[n] > freezeLb[n] + 0.001)) {
      fsVarsAVarSet(aTankLb, uPounds, pa[n], freezeLb[n]);
    }
  }
}
extern "C" MSFS_CALLBACK bool TU154SYS_system_pre_sim_physics_update(FsContext ctx, float dTime) {
  if (!sysOn || ctx != sysCtx) {
    if (otherWarn++ < 3) lg("update for unknown ctx %llx ignored", (unsigned long long)ctx);
    return true;
  }
  double hold = 0;
  if (zHold >= 0) fsVarsZVarGet(zHold, uNumber, &hold);
  // Dev-only hot reload.
  if (zReload >= 0) {
    double reload = 0;
    if (fsVarsZVarGet(zReload, uNumber, &reload) == FS_VAR_ERROR_NONE && reload >= 0.5) {
      lg("hot reload: L:1:TU_RT_reload set, restarting the runtime");
      fsVarsZVarSet(zReload, uNumber, 0);
      sys_shutdown("hot reload", true);
      sys_boot();
      lg("hot reload done: gate %s, runtime restarts on the next RUN frame", GATE_NAME[gate]);
      return true;
    }
  }
  double ap = aread(aPause, uBool, 0), cam = aread(aCamera, uNumber, -1);
  double st = -1;
  if (eSimTime >= 0) fsVarsEVarGet(eSimTime, uSeconds, &st);
  if (st >= 0 && simTimeLast >= 0 && st - simTimeLast <= 1e-6 && dTime > 0) simStallT += dTime; else simStallT = 0;
  simTimeLast = st;
  bool simPaused = (scPauseState & 9u) != 0 || simStallT > SIM_STALL_S;
  bool paused = !(dTime > 0) || ap > 0.5 || simPaused;
  active_pause_fuel(gate == G_RUN && ap > 0.5 && !simPaused);
  if (flowSeq != flowSeqSeen) {
    flowSeqSeen = flowSeq;
    if (flowIsHold(flowLast)) flowHolding = true;
    else if (flowIsDone(flowLast)) {
      bool wasHolding = flowHolding;
      flowHolding = false;
      if (!(flowLast == FsFlowEvent_FlightStart && gate == G_RUN && !wasHolding)) {
        if (gate == G_SETTLE) settleT = 0;
        else if (gate != G_HOLD) gate_set(G_SETTLE, FLOW_NAME[flowLast]);
      }
    }
  }
  bool killed = hold >= 0.5;
  if (killed != killHeld) { lg("kill switch L:1:TU_RT_hold %s", killed ? "set" : "cleared"); killHeld = killed; }
  bool camHold = gate == G_RUN && camHoldsRun(cam);
  if (killed || flowHolding || camHold) {
    if (gate != G_HOLD) gate_set(G_HOLD, killed ? "kill switch" : flowHolding ? FLOW_NAME[flowLast] : "camera RTC/replay");
    holdT += dTime > 0 ? dTime : 0;
    if (!killed && flowHolding && !paused && cam >= 0 && !camBlocksRun(cam)) calmT += dTime; else calmT = 0;
    if (!killed && flowHolding && holdT >= HOLD_TIMEOUT_S && calmT >= HOLD_CALM_S) {
      lg("flow hold timeout (%.0f s)", holdT); flowHolding = false; flowHoldReleased = true;
    }
  } else {
    if (gate == G_HOLD) gate_set(G_SETTLE, "hold released");
    if (gate == G_WAIT) {
      double og = aread(aOnGround, uBool, 0), alt = aread(aAlt, uFeet, 0);
      bool stable = !paused && !camBlocksRun(cam) && og == lastOnGround && alt - lastAlt < 30 && lastAlt - alt < 30;
      waitT = stable ? waitT + dTime : 0;
      lastOnGround = og; lastAlt = alt;
      if (waitT >= WAIT_S) gate_set(G_SETTLE, "stable fallback");
    } else if (gate == G_SETTLE) {
      if (!paused && !camBlocksRun(cam)) settleT += dTime;
      if (settleT >= SETTLE_S) gate_set(G_RUN, "settled");
    }
  }
  sc_owner(L && rtState == 2 && !killed, killed ? "kill switch" : "loaded");
  bool consumeNow = gate == G_RUN && !paused && L && rtState == 2;
  if (consumeNow && !consuming) latch_flush();
  consuming = consumeNow;
  if (gate != G_RUN) { rHead = rCount = 0; mark(4); write_rt(0); return true; }
  if (paused) { rHead = rCount = 0; return true; }
  cmark(1);
  if (!L) {
    if (rtState != 3 && packState == 0) {
      mark(5);
      probe_roots();
      lg("first RUN frame: pkg=\"%s\", work=\"%s\"", pkgRoot[0] ? pkgRoot : "(none)", workRoot[0] ? workRoot : "(none)");
      if (!pkgRoot[0] || !workRoot[0]) { rtState = 3; lg("STOP: package or work folder unreachable"); }
      else { tu154_set_roots(pkgRoot, workRoot); pk_begin(); }
    } else if (rtState != 3 && (packState == 1 || packState == 2)) pk_pump(dTime);
    bool started = packState == 1 && packT == 0;
    if (rtState != 3 && packState >= 3) bridge_load();
    write_rt(0);
    if (started || L || rtState == 3) { log_flush(); logNext = runT + LOG_FLUSH_S; }
    return true;
  }
  if (refFrame == LUA_NOREF || rtState == 3) { write_rt(0); return true; }
  bool entered = runEntered;
  runEntered = false;
  if (entered) runEntryT = runT;
  if (entered && rtState == 2) run_reentry();
  frameNo++;
  double t0 = now_s();
  lua_rawgeti(L, LUA_REGISTRYINDEX, refFrame);
  lua_pushnumber(L, dTime);
  lua_pushboolean(L, entered);
  lua_pushinteger(L, entered ? moveCause : 0);
  if (entered) moveCause = 0;
  if (locator >= 1 || (frameNo % 15) == 1) heapmark(L);
  cmark(2);
  call(3, "TU154_frame");
  cmark(3);
  lua_settop(L, 0);
  if (packState == 3 && (rtState == 2 || rtState == 3)) pk_drop();
  double ms = (now_s() - t0) * 1000.0;
  write_rt(ms);
  if (rtState == 2 && dTime > 0 && rtFrame > 0) {
    stSum += ms; stN++; if (ms > stMax) stMax = ms; stT += dTime;
    if (stT >= 30.0) {
      lg("frames %ld: Lua %.3f ms mean, %.3f max; heap %.1f MB (peak %.1f); WASM %.1f MB; errors %.0f",
         stN, stSum / stN, stMax, tu154_mem_now() / 1048576.0, tu154_mem_peak() / 1048576.0,
         __builtin_wasm_memory_size(0) * 65536.0 / 1048576.0, rtErrors + cErrors);
      stSum = stMax = stT = 0; stN = 0;
    }
  }
  runT += dTime;
  if (runT >= logNext || logLen > LOG_CAP / 2) { log_flush(); logNext = runT + LOG_FLUSH_S; }
  return true;
}
extern "C" MSFS_CALLBACK bool TU154SYS_system_kill(FsContext ctx) {
  calls();
  if (!sysOn || ctx != sysCtx) return true;
  sys_shutdown("system_kill", false);
  sysOn = false;
  gate = G_WAIT;
  write_rt(0);
  if (!workRoot[0]) probe_roots();
  log_flush();
  if (LOG) { fclose(LOG); LOG = nullptr; }
  return true;
}
