import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', 'vendor', 'src', 'lua-5.1.5', 'src');
const OUT = path.join(HERE, 'lua51');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const SKIP = new Set(['lua.c', 'luac.c', 'print.c', 'Makefile']);
for (const f of fs.readdirSync(SRC)) if (!SKIP.has(f)) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));
fs.copyFileSync(path.resolve(SRC, '..', 'COPYRIGHT'), path.join(OUT, 'COPYRIGHT'));
const log = [];
function patch(file, why, from, to, count = 1) {
  const p = path.join(OUT, file);
  let s = fs.readFileSync(p, 'utf8');
  const n = s.split(from).length - 1;
  if (n !== count) throw new Error(`${file}: expected ${count} match(es), found ${n} for: ${from.slice(0, 80)}`);
  s = s.split(from).join(to);
  fs.writeFileSync(p, s);
  log.push(`- **${file}**: ${why}`);
}
// E1: error handling without setjmp/longjmp (MSFS WASM has neither, nor C++ exceptions).
patch('lstate.h', 'E1: per-thread pending-error flag', '  ptrdiff_t errfunc;  /* current error handling function (stack index) */\n};',
  '  ptrdiff_t errfunc;  /* current error handling function (stack index) */\n  lu_byte errpending;  /* tu154 E1: an error is unwinding (no longjmp) */\n};');
patch('lstate.c', 'E1: initialise the flag', '  L->errfunc = 0;\n  setnilvalue(gt(L));', '  L->errfunc = 0;\n  L->errpending = 0;\n  setnilvalue(gt(L));');
patch('ldo.c', 'E1: no setjmp.h', '#include <setjmp.h>\n', '');
patch('ldo.c', 'E1: recover point without a jmp_buf',
  'struct lua_longjmp {\n  struct lua_longjmp *previous;\n  luai_jmpbuf b;\n  volatile int status;  /* error code */\n};',
  'struct lua_longjmp {\n  struct lua_longjmp *previous;\n  volatile int status;  /* error code */\n};\n\n#define TU154_ERRKEY (-742)  /* tu154 E1: registry slot holding the first error object while unwinding */');
patch('ldo.c', 'E1: luaD_throw records the error (status + error object saved in the registry, since the stack slot can be reused while unwinding) and returns; unprotected errors still go to the panic function',
  'void luaD_throw (lua_State *L, int errcode) {\n  if (L->errorJmp) {\n    L->errorJmp->status = errcode;\n    LUAI_THROW(L, L->errorJmp);\n  }',
  'void luaD_throw (lua_State *L, int errcode) {\n  if (L->errorJmp) {\n    if (!L->errpending) {  /* tu154 E1: keep the first error, return instead of longjmp */\n      L->errorJmp->status = errcode;\n      if (errcode == LUA_ERRRUN || errcode == LUA_ERRSYNTAX) {\n        Table *reg = hvalue(registry(L));\n        setobj2t(L, luaH_setnum(L, reg, TU154_ERRKEY), L->top - 1);\n        luaC_barriert(L, reg, L->top - 1);\n      }\n      L->errpending = 1;\n    }\n    return;\n  }');
patch('ldo.c', 'E1: luaD_rawrunprotected calls f directly, consumes the pending error and puts the error object back on top of the stack',
  '  L->errorJmp = &lj;\n  LUAI_TRY(L, &lj,\n    (*f)(L, ud);\n  );\n  L->errorJmp = lj.previous;  /* restore old error handler */\n  return lj.status;',
  '  L->errorJmp = &lj;\n  (*f)(L, ud);  /* tu154 E1: errors set L->errpending and unwind by returning */\n  L->errorJmp = lj.previous;  /* restore old error handler */\n  if (L->errpending) {\n    L->errpending = 0;\n    if (lj.status == LUA_ERRRUN || lj.status == LUA_ERRSYNTAX) {\n      Table *reg = hvalue(registry(L));\n      luaD_checkstack(L, 1);\n      setobj2s(L, L->top, luaH_getnum(reg, TU154_ERRKEY));\n      L->top++;\n      setnilvalue(luaH_setnum(L, reg, TU154_ERRKEY));\n    }\n  }\n  return lj.status;');
patch('ldo.c', 'E1: growCI returns NULL after an error (callers stop)',
  '    luaD_reallocCI(L, 2*L->size_ci);\n    if (L->size_ci > LUAI_MAXCALLS)\n      luaG_runerror(L, "stack overflow");\n  }\n  return ++L->ci;',
  '    luaD_reallocCI(L, 2*L->size_ci);\n    if (L->size_ci > LUAI_MAXCALLS)\n      luaG_runerror(L, "stack overflow");\n  }\n  if (L->errpending) return NULL;  /* tu154 E1 */\n  return ++L->ci;');
patch('ldo.c', 'E1: tryfuncTM returns NULL after "attempt to call"',
  '  if (!ttisfunction(tm))\n    luaG_typeerror(L, func, "call");\n  /* Open a hole',
  '  if (!ttisfunction(tm)) {\n    luaG_typeerror(L, func, "call");\n    return NULL;  /* tu154 E1 */\n  }\n  /* Open a hole');
patch('ldo.h', 'E1: new precall result PCRERR', '#define PCRYIELD	2	/* C funtion yielded */', '#define PCRYIELD	2	/* C funtion yielded */\n#define PCRERR	3	/* tu154 E1: error pending, nothing was called */');
patch('ldo.c', 'E1: luaD_precall makes no call while an error is pending and reports errors raised while entering or inside a C function',
  'int luaD_precall (lua_State *L, StkId func, int nresults) {\n  LClosure *cl;\n  ptrdiff_t funcr;\n  if (!ttisfunction(func)) /* `func\' is not a function? */\n    func = tryfuncTM(L, func);  /* check the `function\' tag method */\n',
  'int luaD_precall (lua_State *L, StkId func, int nresults) {\n  LClosure *cl;\n  ptrdiff_t funcr;\n  if (L->errpending) return PCRERR;  /* tu154 E1 */\n  if (!ttisfunction(func)) { /* `func\' is not a function? */\n    func = tryfuncTM(L, func);  /* check the `function\' tag method */\n    if (func == NULL) return PCRERR;  /* tu154 E1 */\n  }\n');
patch('ldo.c', 'E1: Lua branch: stop if entering the frame failed',
  '    ci = inc_ci(L);  /* now `enter\' new function */\n    ci->func = func;',
  '    ci = inc_ci(L);  /* now `enter\' new function */\n    if (ci == NULL) return PCRERR;  /* tu154 E1 */\n    ci->func = func;');
patch('ldo.c', 'E1: C branch: stop if entering failed; after the C function, pop its frame with nil results and report the error',
  '    ci = inc_ci(L);  /* now `enter\' new function */\n    ci->func = restorestack(L, funcr);',
  '    ci = inc_ci(L);  /* now `enter\' new function */\n    if (ci == NULL) return PCRERR;  /* tu154 E1 */\n    ci->func = restorestack(L, funcr);');
patch('ldo.c', 'E1: (C branch result)',
  '    n = (*curr_func(L)->c.f)(L);  /* do the actual call */\n    lua_lock(L);\n    if (n < 0)  /* yielding? */',
  '    n = (*curr_func(L)->c.f)(L);  /* do the actual call */\n    lua_lock(L);\n    if (L->errpending) {  /* tu154 E1: the C function raised an error */\n      luaD_poscall(L, L->top);  /* pop its frame, results = nils */\n      return PCRERR;\n    }\n    if (n < 0)  /* yielding? */');
patch('ldo.c', 'E1: luaD_call: on a pending error restore the caller\'s frame and leave nResults nils, as a normal return would',
  'void luaD_call (lua_State *L, StkId func, int nResults) {\n  if (++L->nCcalls >= LUAI_MAXCCALLS) {\n    if (L->nCcalls == LUAI_MAXCCALLS)\n      luaG_runerror(L, "C stack overflow");\n    else if (L->nCcalls >= (LUAI_MAXCCALLS + (LUAI_MAXCCALLS>>3)))\n      luaD_throw(L, LUA_ERRERR);  /* error while handing stack error */\n  }\n  if (luaD_precall(L, func, nResults) == PCRLUA)  /* is a Lua function? */\n    luaV_execute(L, 1);  /* call it */\n  L->nCcalls--;\n  luaC_checkGC(L);\n}',
  'static void tu154_callerror (lua_State *L, ptrdiff_t funcr, ptrdiff_t cir, int nResults) {\n  StkId func;\n  int i;\n  L->ci = restoreci(L, cir);  /* tu154 E1: drop the frames the error left behind */\n  L->base = L->ci->base;\n  L->savedpc = L->ci->savedpc;\n  func = restorestack(L, funcr);\n  luaF_close(L, func);\n  L->top = func;\n  for (i = 0; i < nResults; i++) setnilvalue(L->top++);  /* LUA_MULTRET: none */\n}\n\nvoid luaD_call (lua_State *L, StkId func, int nResults) {\n  ptrdiff_t funcr = savestack(L, func);\n  ptrdiff_t cir = saveci(L, L->ci);\n  if (L->errpending) { tu154_callerror(L, funcr, cir, nResults); return; }\n  if (++L->nCcalls >= LUAI_MAXCCALLS) {\n    if (L->nCcalls == LUAI_MAXCCALLS)\n      luaG_runerror(L, "C stack overflow");\n    else if (L->nCcalls >= (LUAI_MAXCCALLS + (LUAI_MAXCCALLS>>3)))\n      luaD_throw(L, LUA_ERRERR);  /* error while handing stack error */\n  }\n  if (luaD_precall(L, func, nResults) == PCRLUA)  /* is a Lua function? */\n    luaV_execute(L, 1);  /* call it */\n  L->nCcalls--;\n  if (L->errpending) { tu154_callerror(L, funcr, cir, nResults); return; }\n  luaC_checkGC(L);\n}');
patch('lvm.c', 'E1: every protected VM operation returns from luaV_execute when an error is pending',
  '#define Protect(x)	{ L->savedpc = pc; {x;}; base = L->base; }',
  '#define Protect(x)	{ L->savedpc = pc; {x;}; base = L->base; if (L->errpending) return; }');
patch('lvm.c', 'E1: numeric for-loop preparation errors',
  '          luaG_runerror(L, LUA_QL("for") " step must be a number");\n        setnvalue(ra, luai_numsub(nvalue(ra), nvalue(pstep)));',
  '          luaG_runerror(L, LUA_QL("for") " step must be a number");\n        if (L->errpending) return;  /* tu154 E1 */\n        setnvalue(ra, luai_numsub(nvalue(ra), nvalue(pstep)));');
patch('ldebug.c', 'E1: while an error is pending no further error is raised (no handler call, no message pushed)',
  'void luaG_errormsg (lua_State *L) {\n  if (L->errfunc != 0) {',
  'void luaG_errormsg (lua_State *L) {\n  if (L->errpending) return;  /* tu154 E1 */\n  if (L->errfunc != 0) {');
patch('ldebug.c', 'E1: (runerror)',
  'void luaG_runerror (lua_State *L, const char *fmt, ...) {\n  va_list argp;\n  va_start(argp, fmt);',
  'void luaG_runerror (lua_State *L, const char *fmt, ...) {\n  va_list argp;\n  if (L->errpending) return;  /* tu154 E1 */\n  va_start(argp, fmt);');
patch('llex.c', 'E1: lexer errors: keep the first; afterwards the lexer only returns end-of-stream so the parser stops',
  'void luaX_lexerror (LexState *ls, const char *msg, int token) {\n  char buff[MAXSRC];\n  luaO_chunkid',
  'void luaX_lexerror (LexState *ls, const char *msg, int token) {\n  char buff[MAXSRC];\n  if (ls->L->errpending) return;  /* tu154 E1 */\n  luaO_chunkid');
patch('llex.c', 'E1: (next)', 'void luaX_next (LexState *ls) {\n  ls->lastline = ls->linenumber;\n',
  'void luaX_next (LexState *ls) {\n  ls->lastline = ls->linenumber;\n  if (ls->L->errpending) { ls->t.token = TK_EOS; ls->lookahead.token = TK_EOS; return; }  /* tu154 E1 */\n');
patch('llex.c', 'E1: (lookahead)', '  lua_assert(ls->lookahead.token == TK_EOS);\n  ls->lookahead.token = llex(ls, &ls->lookahead.seminfo);',
  '  lua_assert(ls->lookahead.token == TK_EOS);\n  if (ls->L->errpending) { ls->lookahead.token = TK_EOS; return; }  /* tu154 E1 */\n  ls->lookahead.token = llex(ls, &ls->lookahead.seminfo);');
patch('llex.c', 'E1: unfinished long string/comment: leave the scanning loop after the error (it would spin on EOZ)',
  '        luaX_lexerror(ls, (seminfo) ? "unfinished long string" :\n                                   "unfinished long comment", TK_EOS);\n        break;  /* to avoid warnings */',
  '        luaX_lexerror(ls, (seminfo) ? "unfinished long string" :\n                                   "unfinished long comment", TK_EOS);\n        return;  /* tu154 E1 */');
patch('llex.c', 'E1: unfinished string: leave the scanning loop after the error', '        luaX_lexerror(ls, "unfinished string", TK_EOS);\n        continue;  /* to avoid warnings */',
  '        luaX_lexerror(ls, "unfinished string", TK_EOS);\n        return;  /* tu154 E1 */');
patch('llex.c', 'E1: (newline in string)', '        luaX_lexerror(ls, "unfinished string", TK_STRING);\n        continue;  /* to avoid warnings */',
  '        luaX_lexerror(ls, "unfinished string", TK_STRING);\n        return;  /* tu154 E1 */');
patch('llex.c', 'E1: the token loop returns end-of-stream once an error is pending', 'static int llex (LexState *ls, SemInfo *seminfo) {\n  luaZ_resetbuffer(ls->buff);\n  for (;;) {\n',
  'static int llex (LexState *ls, SemInfo *seminfo) {\n  luaZ_resetbuffer(ls->buff);\n  for (;;) {\n    if (ls->L->errpending) return TK_EOS;  /* tu154 E1 */\n');
{
  const p = path.join(OUT, 'lcode.c');
  let s = fs.readFileSync(p, 'utf8');
  let n = 0;
  s = s.replace(/^((?:static )?(void|int) (luaK_\w+) \(FuncState \*fs[^)]*\) \{\n)/gm, (m, head, ret, name) => {
    n++;
    const val = ret === 'void' ? '' : (name === 'luaK_jump' ? ' NO_JUMP' : ' 0');
    return head + `  if (fs->L->errpending) return${val};  /* tu154 E1: no code generation after a syntax error */\n`;
  });
  if (n < 25) throw new Error('lcode.c: only ' + n + ' luaK_ functions guarded');
  fs.writeFileSync(p, s);
  log.push(`- **lcode.c**: E1: ${n} luaK_* code generator entry points return at once while a syntax error is pending`);
}
patch('lparser.c', 'E1: the statement loop stops once a syntax error is pending (a statement that failed may not have consumed its token)',
  '  while (!islast && !block_follow(ls->t.token)) {\n    islast = statement(ls);',
  '  while (!islast && !block_follow(ls->t.token) && !ls->L->errpending) {  /* tu154 E1 */\n    islast = statement(ls);');
patch('lparser.c', 'E1: "unexpected symbol" leaves a defined (void) expression', '      luaX_syntaxerror(ls, "unexpected symbol");\n      return;',
  '      luaX_syntaxerror(ls, "unexpected symbol");\n      init_exp(v, VVOID, 0);  /* tu154 E1 */\n      return;');
patch('lparser.c', 'E1: limits on locals/upvalues: no array write past the limit', '  luaY_checklimit(fs, fs->nactvar+n+1, LUAI_MAXVARS, "local variables");\n  fs->actvar',
  '  luaY_checklimit(fs, fs->nactvar+n+1, LUAI_MAXVARS, "local variables");\n  if (ls->L->errpending) return;  /* tu154 E1 */\n  fs->actvar');
patch('lparser.c', 'E1: (upvalues)', '  luaY_checklimit(fs, f->nups + 1, LUAI_MAXUPVALUES, "upvalues");\n', '  luaY_checklimit(fs, f->nups + 1, LUAI_MAXUPVALUES, "upvalues");\n  if (fs->L->errpending) return 0;  /* tu154 E1 */\n');
patch('lparser.c', 'E1: table constructor size fix-up only without error',
  '  SETARG_B(fs->f->code[pc], luaO_int2fb(cc.na)); /* set initial array size */\n  SETARG_C(fs->f->code[pc], luaO_int2fb(cc.nh));  /* set initial table size */',
  '  if (ls->L->errpending) return;  /* tu154 E1 */\n  SETARG_B(fs->f->code[pc], luaO_int2fb(cc.na)); /* set initial array size */\n  SETARG_C(fs->f->code[pc], luaO_int2fb(cc.nh));  /* set initial table size */');
patch('lparser.c', 'E1: call statement fix-up only without error', '  if (v.v.k == VCALL)  /* stat -> func */\n    SETARG_C(getcode(fs, &v.v), 1);',
  '  if (ls->L->errpending) return;  /* tu154 E1 */\n  if (v.v.k == VCALL)  /* stat -> func */\n    SETARG_C(getcode(fs, &v.v), 1);');
patch('lparser.c', 'E1: tail call fix-up only without error', '      if (e.k == VCALL && nret == 1) {  /* tail call? */',
  '      if (e.k == VCALL && nret == 1 && !ls->L->errpending) {  /* tail call? (tu154 E1) */');
patch('lmem.c', 'E1: memory exhaustion is fatal (callers cannot continue with a NULL block)',
  '  if (block == NULL && nsize > 0)\n    luaD_throw(L, LUA_ERRMEM);',
  '  if (block == NULL && nsize > 0)\n    tu154_fatal(L, "Lua: out of memory");  /* tu154 E1 */');
patch('lmem.c', 'E1: (block too big / array limits are fatal too)',
  'void *luaM_toobig (lua_State *L) {\n  luaG_runerror(L, "memory allocation error: block too big");',
  'void *luaM_toobig (lua_State *L) {\n  tu154_fatal(L, "Lua: memory allocation error: block too big");  /* tu154 E1 */');
patch('lmem.c', 'E1: (growaux)', '    if (*size >= limit)  /* cannot grow even a little? */\n      luaG_runerror(L, errormsg);',
  '    if (*size >= limit)  /* cannot grow even a little? */\n      tu154_fatal(L, errormsg);  /* tu154 E1 */');
patch('lmem.h', 'E1: fatal-error hook provided by the runtime (tu154rt.c)', '#include "lua.h"\n',
  '#include "lua.h"\n\nvoid tu154_fatal (lua_State *L, const char *msg);  /* tu154 E1: provided by the runtime, does not return */\n');
patch('lauxlib.c', 'E1: luaL_checklstring returns "" (not NULL) after a type error, so library code that keeps running reads a valid string',
  '  const char *s = lua_tolstring(L, narg, len);\n  if (!s) tag_error(L, narg, LUA_TSTRING);\n  return s;',
  '  const char *s = lua_tolstring(L, narg, len);\n  if (!s) { tag_error(L, narg, LUA_TSTRING); if (len) *len = 0; return ""; }  /* tu154 E1 */\n  return s;');
patch('liolib.c', 'E1: a bad file argument yields a closed-file handle instead of a NULL pointer',
  '#define tofilep(L)	((FILE **)luaL_checkudata(L, 1, LUA_FILEHANDLE))',
  'static FILE *tu154_nofile = NULL;  /* tu154 E1 */\nstatic FILE **tu154_tofilep (lua_State *L) {\n  FILE **p = (FILE **)luaL_checkudata(L, 1, LUA_FILEHANDLE);\n  return p ? p : &tu154_nofile;\n}\n#define tofilep(L)	tu154_tofilep(L)');
patch('liolib.c', 'E1: read/write/seek/setvbuf/readline stop on a closed or invalid file', 'static int g_read (lua_State *L, FILE *f, int first) {\n  int nargs = lua_gettop(L) - 1;',
  'static int g_read (lua_State *L, FILE *f, int first) {\n  int nargs = lua_gettop(L) - 1;\n  if (f == NULL) return 0;  /* tu154 E1 */');
patch('liolib.c', 'E1: (write)', 'static int g_write (lua_State *L, FILE *f, int arg) {\n  int nargs = lua_gettop(L) - 1;',
  'static int g_write (lua_State *L, FILE *f, int arg) {\n  int nargs = lua_gettop(L) - 1;\n  if (f == NULL) return 0;  /* tu154 E1 */');
patch('liolib.c', 'E1: (seek)', '  FILE *f = tofile(L);\n  int op = luaL_checkoption(L, 2, "cur", modenames);',
  '  FILE *f = tofile(L);\n  int op;\n  if (f == NULL) return 0;  /* tu154 E1 */\n  op = luaL_checkoption(L, 2, "cur", modenames);');
patch('liolib.c', 'E1: (setvbuf)', '  FILE *f = tofile(L);\n  int op = luaL_checkoption(L, 2, NULL, modenames);',
  '  FILE *f = tofile(L);\n  int op;\n  if (f == NULL) return 0;  /* tu154 E1 */\n  op = luaL_checkoption(L, 2, NULL, modenames);');
patch('liolib.c', 'E1: (readline)', '  if (f == NULL)  /* file is already closed? */\n    luaL_error(L, "file is already closed");\n  sucess = read_line(L, f);',
  '  if (f == NULL)  /* file is already closed? */\n    return luaL_error(L, "file is already closed");  /* tu154 E1 */\n  sucess = read_line(L, f);');
// WASI / MSFS platform: no system(), tmpfile(), tmpnam(); clock() needs an emulation library; paths go through the runtime's tu154_path().
patch('liolib.c', 'platform: io.tmpfile unavailable', '  *pf = tmpfile();', '  *pf = NULL;  /* tu154: no tmpfile() in the MSFS sysroot */');
patch('loslib.c', 'platform: os.execute has no shell', '  lua_pushinteger(L, system(luaL_optstring(L, 1, NULL)));', '  (void)luaL_optstring(L, 1, NULL);\n  lua_pushinteger(L, -1);  /* tu154: no shell in WASM */');
patch('luaconf.h', 'platform: WASI has no L_tmpnam', '#define LUA_TMPNAMBUFSIZE\tL_tmpnam', '#define LUA_TMPNAMBUFSIZE\t32  /* tu154: no L_tmpnam in WASI */');
patch('loslib.c', 'platform: os.tmpname unavailable', '  lua_tmpnam(buff, err);\n  if (err)', '  buff[0] = 0; err = 1;  /* tu154: no tmpnam() */\n  if (err)');
patch('loslib.c', 'platform: os.clock from the monotonic clock', '  lua_pushnumber(L, ((lua_Number)clock())/(lua_Number)CLOCKS_PER_SEC);',
  '  struct timespec ts;  /* tu154: clock() needs wasi-emulated-process-clocks; use the monotonic clock */\n  clock_gettime(CLOCK_MONOTONIC, &ts);\n  lua_pushnumber(L, (lua_Number)ts.tv_sec + (lua_Number)ts.tv_nsec * 1e-9);');
patch('loslib.c', 'platform: os.exit does not end the host', '  exit(luaL_optint(L, 1, EXIT_SUCCESS));', '  (void)luaL_optint(L, 1, EXIT_SUCCESS);\n  return luaL_error(L, "os.exit is not available");  /* tu154 */');
patch('loslib.c', 'platform: paths through tu154_path (remove)', '  return os_pushresult(L, remove(filename) == 0, filename);', '  return os_pushresult(L, remove(tu154_path(filename)) == 0, filename);');
patch('loslib.c', 'platform: paths through tu154_path (rename)', '  return os_pushresult(L, rename(fromname, toname) == 0, fromname);', '  char tmp[1024];\n  strncpy(tmp, tu154_path(fromname), sizeof(tmp) - 1); tmp[sizeof(tmp) - 1] = 0;\n  return os_pushresult(L, rename(tmp, tu154_path(toname)) == 0, fromname);');
patch('loslib.c', 'platform: declarations', '#include "lualib.h"\n', '#include "lualib.h"\n\nconst char *tu154_path (const char *p);  /* tu154: runtime path mapping */\n');
patch('liolib.c', 'platform: declarations', '#include "lualib.h"\n', '#include "lualib.h"\n\nconst char *tu154_path (const char *p);  /* tu154: runtime path mapping */\n');
patch('liolib.c', 'platform: paths through tu154_path (io.open, io.lines, io.input/output)', '  *pf = fopen(filename, mode);', '  *pf = fopen(tu154_path(filename), mode);', 2);
patch('liolib.c', 'platform: (io.lines)', '    *pf = fopen(filename, "r");', '    *pf = fopen(tu154_path(filename), "r");');
patch('lauxlib.c', 'platform: luaL_loadfile through tu154_path', '    lf.f = fopen(filename, "r");', '    lf.f = fopen(tu154_path(filename), "r");');
patch('lauxlib.c', 'platform: no binary reopen of precompiled chunk files (f_parser rejects them; freopen pulls in the WASI fd_renumber import, which no module MSFS loads on this PC imports)',
  '  if (c == LUA_SIGNATURE[0] && filename) {  /* binary file? */\n    lf.f = freopen(filename, "rb", lf.f);  /* reopen in binary mode */\n    if (lf.f == NULL) return errfile(L, "reopen", fnameindex);\n    /* skip eventual `#!...\' */\n   while ((c = getc(lf.f)) != EOF && c != LUA_SIGNATURE[0]) ;\n    lf.extraline = 0;\n  }\n',
  '  /* tu154: precompiled chunks are rejected by f_parser; no freopen */\n');
patch('lauxlib.c', 'platform: declarations', '#include "lauxlib.h"\n', '#include "lauxlib.h"\n\nconst char *tu154_path (const char *p);  /* tu154: runtime path mapping */\n');
// LuaJIT compatibility used by Felis
patch('lstrlib.c', 'LuaJIT compat: pattern class %g (printable except space), used by LTN_STS.lua, parseFPL and the navdata loaders',
  "    case 'x' : res = isxdigit(c); break;\n", "    case 'x' : res = isxdigit(c); break;\n    case 'g' : res = isgraph(c); break;  /* tu154: LuaJIT/5.2 %g */\n");
patch('lstrlib.c', 'E1: malformed-pattern errors stop scanning at the terminator instead of reading past it',
  '      if (*p == \'\\0\')\n        luaL_error(ms->L, "malformed pattern (ends with " LUA_QL("%%") ")");\n      return p+1;',
  '      if (*p == \'\\0\') {\n        luaL_error(ms->L, "malformed pattern (ends with " LUA_QL("%%") ")");\n        return p;  /* tu154 E1 */\n      }\n      return p+1;');
patch('lstrlib.c', 'E1: (bracket class)', '        if (*p == \'\\0\')\n          luaL_error(ms->L, "malformed pattern (missing " LUA_QL("]") ")");\n        if (*(p++) == L_ESC && *p != \'\\0\')',
  '        if (*p == \'\\0\') {\n          luaL_error(ms->L, "malformed pattern (missing " LUA_QL("]") ")");\n          return p;  /* tu154 E1 */\n        }\n        if (*(p++) == L_ESC && *p != \'\\0\')');
// E1 hardening.
patch('lua.h', 'E1+: API to query the pending error (for library code)', 'LUA_API int   (lua_error) (lua_State *L);\n',
  'LUA_API int   (lua_error) (lua_State *L);\nLUA_API int   (lua_tu154errpending) (lua_State *L);  /* tu154 E1: an error is unwinding (no longjmp) */\n');
patch('lapi.c', 'E1+: (query function)', 'LUA_API int lua_error (lua_State *L) {\n  lua_lock(L);\n  api_checknelems(L, 1);\n  luaG_errormsg(L);\n  lua_unlock(L);\n  return 0;  /* to avoid warnings */\n}\n',
  'LUA_API int lua_error (lua_State *L) {\n  lua_lock(L);\n  api_checknelems(L, 1);\n  luaG_errormsg(L);\n  lua_unlock(L);\n  return 0;  /* to avoid warnings */\n}\n\n\nLUA_API int lua_tu154errpending (lua_State *L) {  /* tu154 E1 */\n  return L->errpending;\n}\n');
patch('ldo.c', 'E1+: (b) a protected call made while an error unwinds runs nothing and fails (the outer error stays pending; before, it was consumed and e.g. loadstring(nil) returned a function with no code)',
  'int luaD_rawrunprotected (lua_State *L, Pfunc f, void *ud) {\n  struct lua_longjmp lj;\n  lj.status = 0;',
  'int luaD_rawrunprotected (lua_State *L, Pfunc f, void *ud) {\n  struct lua_longjmp lj;\n  if (L->errpending) return LUA_ERRRUN;  /* tu154 E1: an outer error is unwinding: start nothing */\n  lj.status = 0;');
patch('ldo.c', 'E1+: no precompiled chunks (lundump.c error paths are not E1-safe; Felis ships source); no closure for a prototype whose parse failed',
  '  luaC_checkGC(L);\n  tf = ((c == LUA_SIGNATURE[0]) ? luaU_undump : luaY_parser)(L, p->z,\n                                                             &p->buff, p->name);\n',
  '  luaC_checkGC(L);\n  if (c == LUA_SIGNATURE[0]) {  /* tu154 E1 */\n    luaO_pushfstring(L, "%s: precompiled chunks are not supported", p->name);\n    luaD_throw(L, LUA_ERRSYNTAX);\n    return;\n  }\n  tf = luaY_parser(L, p->z, &p->buff, p->name);\n  if (L->errpending) return;  /* tu154 E1: syntax error */\n');
patch('lauxlib.c', 'E1+: (a) luaL_argerror pushes nothing while an error is pending', 'LUALIB_API int luaL_argerror (lua_State *L, int narg, const char *extramsg) {\n  lua_Debug ar;\n',
  'LUALIB_API int luaL_argerror (lua_State *L, int narg, const char *extramsg) {\n  lua_Debug ar;\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1: keep the first error, push nothing */\n');
patch('lauxlib.c', 'E1+: (a) (luaL_typerror)', 'LUALIB_API int luaL_typerror (lua_State *L, int narg, const char *tname) {\n  const char *msg = lua_pushfstring',
  'LUALIB_API int luaL_typerror (lua_State *L, int narg, const char *tname) {\n  const char *msg;\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n  msg = lua_pushfstring');
patch('lauxlib.c', 'E1+: (a) (luaL_error)', 'LUALIB_API int luaL_error (lua_State *L, const char *fmt, ...) {\n  va_list argp;\n  va_start(argp, fmt);',
  'LUALIB_API int luaL_error (lua_State *L, const char *fmt, ...) {\n  va_list argp;\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n  va_start(argp, fmt);');
patch('lapi.c', 'E1+: (c) lua_rawget on a non-table gives nil', '  t = index2adr(L, idx);\n  api_check(L, ttistable(t));\n  setobj2s(L, L->top - 1, luaH_get(hvalue(t), L->top - 1));',
  '  t = index2adr(L, idx);\n  api_check(L, ttistable(t));\n  if (!ttistable(t)) { setnilvalue(L->top - 1); lua_unlock(L); return; }  /* tu154 E1 */\n  setobj2s(L, L->top - 1, luaH_get(hvalue(t), L->top - 1));');
patch('lapi.c', 'E1+: (c) lua_rawgeti on a non-table pushes nil', '  o = index2adr(L, idx);\n  api_check(L, ttistable(o));\n  setobj2s(L, L->top, luaH_getnum(hvalue(o), n));',
  '  o = index2adr(L, idx);\n  api_check(L, ttistable(o));\n  if (!ttistable(o)) { setnilvalue(L->top); api_incr_top(L); lua_unlock(L); return; }  /* tu154 E1 */\n  setobj2s(L, L->top, luaH_getnum(hvalue(o), n));');
patch('lapi.c', 'E1+: (c) lua_rawset on a non-table pops key and value', '  t = index2adr(L, idx);\n  api_check(L, ttistable(t));\n  setobj2t(L, luaH_set(L, hvalue(t), L->top-2), L->top-1);',
  '  t = index2adr(L, idx);\n  api_check(L, ttistable(t));\n  if (!ttistable(t)) { L->top -= 2; lua_unlock(L); return; }  /* tu154 E1 */\n  setobj2t(L, luaH_set(L, hvalue(t), L->top-2), L->top-1);');
patch('lapi.c', 'E1+: (c) lua_rawseti on a non-table pops the value', '  o = index2adr(L, idx);\n  api_check(L, ttistable(o));\n  setobj2t(L, luaH_setnum(L, hvalue(o), n), L->top-1);',
  '  o = index2adr(L, idx);\n  api_check(L, ttistable(o));\n  if (!ttistable(o)) { L->top--; lua_unlock(L); return; }  /* tu154 E1 */\n  setobj2t(L, luaH_setnum(L, hvalue(o), n), L->top-1);');
patch('lapi.c', 'E1+: (c) lua_next on a non-table ends the traversal', '  t = index2adr(L, idx);\n  api_check(L, ttistable(t));\n  more = luaH_next(L, hvalue(t), L->top - 1);',
  '  t = index2adr(L, idx);\n  api_check(L, ttistable(t));\n  if (!ttistable(t)) { L->top -= 1; lua_unlock(L); return 0; }  /* tu154 E1 */\n  more = luaH_next(L, hvalue(t), L->top - 1);');
patch('lapi.c', 'E1+: (c) lua_setmetatable ignores a metatable that is neither nil nor a table', '  else {\n    api_check(L, ttistable(L->top - 1));\n    mt = hvalue(L->top - 1);\n  }',
  '  else {\n    api_check(L, ttistable(L->top - 1));\n    if (!ttistable(L->top - 1)) { L->top--; lua_unlock(L); return 0; }  /* tu154 E1 */\n    mt = hvalue(L->top - 1);\n  }');
patch('lapi.c', 'E1+: (c) lua_setfenv ignores an environment that is not a table', '  api_checkvalidindex(L, o);\n  api_check(L, ttistable(L->top - 1));\n  switch (ttype(o)) {',
  '  api_checkvalidindex(L, o);\n  api_check(L, ttistable(L->top - 1));\n  if (!ttistable(L->top - 1)) { L->top--; lua_unlock(L); return 0; }  /* tu154 E1 */\n  switch (ttype(o)) {');
patch('ltable.c', 'E1+: (e) t[nil] / t[NaN] = v writes to a sink instead of inserting a nil/NaN key',
  '    if (ttisnil(key)) luaG_runerror(L, "table index is nil");\n    else if (ttisnumber(key) && luai_numisnan(nvalue(key)))\n      luaG_runerror(L, "table index is NaN");\n    return newkey(L, t, key);',
  '    if (ttisnil(key) || (ttisnumber(key) && luai_numisnan(nvalue(key)))) {  /* tu154 E1 */\n      static TValue tu154_sink;\n      if (ttisnil(key)) luaG_runerror(L, "table index is nil");\n      else luaG_runerror(L, "table index is NaN");\n      setnilvalue(&tu154_sink);\n      return &tu154_sink;\n    }\n    return newkey(L, t, key);');
patch('lvm.c', 'E1+: (e) indexing a non-table leaves a defined (nil) result (lua_getfield/lua_gettable push that slot; a stale slot could hold a freed object)',
  '    else if (ttisnil(tm = luaT_gettmbyobj(L, t, TM_INDEX)))\n      luaG_typeerror(L, t, "index");\n    if (ttisfunction(tm)) {\n      callTMres(L, val, tm, t, key);',
  '    else if (ttisnil(tm = luaT_gettmbyobj(L, t, TM_INDEX))) {\n      luaG_typeerror(L, t, "index");\n      setnilvalue(val);  /* tu154 E1 */\n      return;\n    }\n    if (ttisfunction(tm)) {\n      callTMres(L, val, tm, t, key);');
patch('lvm.c', 'E1+: (e) (loop in gettable)', '  luaG_runerror(L, "loop in gettable");\n}', '  luaG_runerror(L, "loop in gettable");\n  setnilvalue(val);  /* tu154 E1 */\n}');
patch('lvm.c', 'E1+: (d) assigning into a non-table stops at once', '    else if (ttisnil(tm = luaT_gettmbyobj(L, t, TM_NEWINDEX)))\n      luaG_typeerror(L, t, "index");\n    if (ttisfunction(tm)) {\n      callTM(L, tm, t, key, val);',
  '    else if (ttisnil(tm = luaT_gettmbyobj(L, t, TM_NEWINDEX))) {\n      luaG_typeerror(L, t, "index");\n      return;  /* tu154 E1 */\n    }\n    if (ttisfunction(tm)) {\n      callTM(L, tm, t, key, val);');
patch('lbaselib.c', 'E1+: (e) getfenv/setfenv with an invalid level: no lua_getinfo on an unset lua_Debug',
  '    if (lua_getstack(L, level, &ar) == 0)\n      luaL_argerror(L, 1, "invalid level");\n    lua_getinfo(L, "f", &ar);',
  '    if (lua_getstack(L, level, &ar) == 0) {\n      luaL_argerror(L, 1, "invalid level");\n      lua_pushnil(L);  /* tu154 E1 */\n      return;\n    }\n    lua_getinfo(L, "f", &ar);');
patch('lbaselib.c', 'E1+: (c) setmetatable(non-table, mt) must not set the metatable of a whole type',
  '                    "nil or table expected");\n  if (luaL_getmetafield(L, 1, "__metatable"))\n    luaL_error(L, "cannot change a protected metatable");\n  lua_settop(L, 2);',
  '                    "nil or table expected");\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n  if (luaL_getmetafield(L, 1, "__metatable"))\n    return luaL_error(L, "cannot change a protected metatable");  /* tu154 E1 */\n  lua_settop(L, 2);');
patch('lbaselib.c', 'E1+: (e) collectgarbage(bad option) must not run option 0 ("stop")',
  '  int o = luaL_checkoption(L, 1, "collect", opts);\n  int ex = luaL_optint(L, 2, 0);\n  int res = lua_gc(L, optsnum[o], ex);',
  '  int o = luaL_checkoption(L, 1, "collect", opts);\n  int ex = luaL_optint(L, 2, 0);\n  int res;\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n  res = lua_gc(L, optsnum[o], ex);');
patch('lbaselib.c', 'E1+: (e) coroutine.status/resume of a non-coroutine: no NULL thread', '  luaL_argcheck(L, co, 1, "coroutine expected");\n  lua_pushstring(L, statnames[costatus(L, co)]);',
  '  luaL_argcheck(L, co, 1, "coroutine expected");\n  if (co == NULL) return 0;  /* tu154 E1 */\n  lua_pushstring(L, statnames[costatus(L, co)]);');
patch('lbaselib.c', 'E1+: (e) (resume)', '  luaL_argcheck(L, co, 1, "coroutine expected");\n  r = auxresume(L, co, lua_gettop(L) - 1);',
  '  luaL_argcheck(L, co, 1, "coroutine expected");\n  if (co == NULL) return 0;  /* tu154 E1 */\n  r = auxresume(L, co, lua_gettop(L) - 1);');
patch('lstrlib.c', 'E1+: (e) string.byte: never push more values than the stack holds', '  luaL_checkstack(L, n, "string slice too long");\n  for (i=0; i<n; i++)',
  '  if (lua_tu154errpending(L) || !lua_checkstack(L, n))  /* tu154 E1 (message as luaL_checkstack) */\n    return luaL_error(L, "stack overflow (%s)", "string slice too long");\n  for (i=0; i<n; i++)');
patch('lstrlib.c', 'E1+: (e) invalid back-reference: no capture slot is read', '  if (l < 0 || l >= ms->level || ms->capture[l].len == CAP_UNFINISHED)\n    return luaL_error(ms->L, "invalid capture index");\n  return l;',
  '  if (l < 0 || l >= ms->level || ms->capture[l].len == CAP_UNFINISHED) {\n    luaL_error(ms->L, "invalid capture index");\n    return -1;  /* tu154 E1 */\n  }\n  return l;');
patch('lstrlib.c', 'E1+: (e) (match_capture)', '  l = check_capture(ms, l);\n  len = ms->capture[l].len;', '  l = check_capture(ms, l);\n  if (l < 0) return NULL;  /* tu154 E1 */\n  len = ms->capture[l].len;');
patch('lstrlib.c', 'E1+: (e) unmatched ")" in a pattern: no capture slot is written', '    if (ms->capture[level].len == CAP_UNFINISHED) return level;\n  return luaL_error(ms->L, "invalid pattern capture");',
  '    if (ms->capture[level].len == CAP_UNFINISHED) return level;\n  luaL_error(ms->L, "invalid pattern capture");\n  return -1;  /* tu154 E1 */');
patch('lstrlib.c', 'E1+: (e) (end_capture)', '  int l = capture_to_close(ms);\n  const char *res;\n  ms->capture[l].len = s - ms->capture[l].init;  /* close capture */',
  '  int l = capture_to_close(ms);\n  const char *res;\n  if (l < 0) return NULL;  /* tu154 E1 */\n  ms->capture[l].len = s - ms->capture[l].init;  /* close capture */');
patch('lstrlib.c', 'E1+: (e) %b without two characters: no read past the pattern end', '  if (*p == 0 || *(p+1) == 0)\n    luaL_error(ms->L, "unbalanced pattern");\n  if (*s != *p) return NULL;',
  '  if (*p == 0 || *(p+1) == 0) {\n    luaL_error(ms->L, "unbalanced pattern");\n    return NULL;  /* tu154 E1 */\n  }\n  if (*s != *p) return NULL;');
patch('lstrlib.c', 'E1+: (e) more than 32 captures: no write past capture[]', '  if (level >= LUA_MAXCAPTURES) luaL_error(ms->L, "too many captures");\n  ms->capture[level].init = s;',
  '  if (level >= LUA_MAXCAPTURES) { luaL_error(ms->L, "too many captures"); return NULL; }  /* tu154 E1 */\n  ms->capture[level].init = s;');
patch('lstrlib.c', 'E1+: (e) unfinished/invalid capture: push nil (an unfinished capture has length -1: pushing it aborted the VM)',
  '    else\n      luaL_error(ms->L, "invalid capture index");\n  }\n  else {\n    ptrdiff_t l = ms->capture[i].len;\n    if (l == CAP_UNFINISHED) luaL_error(ms->L, "unfinished capture");\n    if (l == CAP_POSITION)',
  '    else {\n      luaL_error(ms->L, "invalid capture index");\n      lua_pushnil(ms->L);  /* tu154 E1: callers expect one value */\n    }\n  }\n  else {\n    ptrdiff_t l = ms->capture[i].len;\n    if (l == CAP_UNFINISHED) { luaL_error(ms->L, "unfinished capture"); lua_pushnil(ms->L); return; }  /* tu154 E1 */\n    if (l == CAP_POSITION)');
patch('lstrlib.c', 'E1+: (d) string.find/match stop scanning on a pending error', '    } while (s1++ < ms.src_end && !anchor);', '    } while (s1++ < ms.src_end && !anchor && !lua_tu154errpending(L));  /* tu154 E1 */');
patch('lstrlib.c', 'E1+: (d) (gmatch)', '       src <= ms.src_end;\n       src++) {', '       src <= ms.src_end && !lua_tu154errpending(L);  /* tu154 E1 */\n       src++) {');
patch('lstrlib.c', 'E1+: (d) (gsub)', '  while (n < max_s) {', '  while (n < max_s && !lua_tu154errpending(L)) {  /* tu154 E1 */');
patch('lstrlib.c', 'E1+: (e) gsub with a bad replacement type: add_value would pop values it never pushed (stack underflow)',
  '                      "string/function/table expected");\n  luaL_buffinit(L, &b);',
  '                      "string/function/table expected");\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n  luaL_buffinit(L, &b);');
patch('lstrlib.c', 'E1+: (e) string.format: repeated flags would overflow form[]; no sprintf with a format that failed',
  '  if ((size_t)(p - strfrmt) >= sizeof(FLAGS))\n    luaL_error(L, "invalid format (repeated flags)");',
  '  if ((size_t)(p - strfrmt) >= sizeof(FLAGS)) {\n    luaL_error(L, "invalid format (repeated flags)");\n    *form = \'\\0\';\n    return p;  /* tu154 E1 */\n  }');
patch('lstrlib.c', 'E1+: (e) (format)', '      strfrmt = scanformat(L, strfrmt, form);\n      switch (*strfrmt++) {',
  '      strfrmt = scanformat(L, strfrmt, form);\n      if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n      switch (*strfrmt++) {');
patch('ltablib.c', 'E1+: (d) table.concat stops at the first bad value', '  for (; i < last; i++) {\n    addfield(L, &b, i);',
  '  for (; i < last && !lua_tu154errpending(L); i++) {  /* tu154 E1 */\n    addfield(L, &b, i);');
patch('loadlib.c', 'E1+: (d) require of a missing module: the loader loop ended only by its error (endless loop)',
  '    if (lua_isnil(L, -1))\n      luaL_error(L, "module " LUA_QS " not found:%s",\n                    name, lua_tostring(L, -2));\n    lua_pushstring(L, name);',
  '    if (lua_isnil(L, -1) || lua_tu154errpending(L))  /* tu154 E1 */\n      return luaL_error(L, "module " LUA_QS " not found:%s",\n                    name, lua_tostring(L, -2));\n    lua_pushstring(L, name);');
patch('loadlib.c', 'E1+: (e) a module that raised an error stays marked as failed (_LOADED[name] = sentinel), as after a longjmp',
  '  lua_call(L, 1, 1);  /* run loaded module */\n', '  lua_call(L, 1, 1);  /* run loaded module */\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n');
patch('loadlib.c', 'E1+: (e) package.path not a string: no NULL path is scanned', '  if (path == NULL)\n    luaL_error(L, LUA_QL("package.%s") " must be a string", pname);\n  lua_pushliteral(L, "");  /* error accumulator */',
  '  if (path == NULL) {\n    luaL_error(L, LUA_QL("package.%s") " must be a string", pname);\n    return NULL;  /* tu154 E1 */\n  }\n  lua_pushliteral(L, "");  /* error accumulator */');
patch('loadlib.c', 'E1+: (c) package.seeall(non-table) must not set the metatable of a whole type', '  luaL_checktype(L, 1, LUA_TTABLE);\n  if (!lua_getmetatable(L, 1)) {',
  '  luaL_checktype(L, 1, LUA_TTABLE);\n  if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n  if (!lua_getmetatable(L, 1)) {');
patch('liolib.c', 'E1+: (e) closing a non-file: no call through a NULL function pointer (WASM trap)', '  lua_getfenv(L, 1);\n  lua_getfield(L, -1, "__close");\n  return (lua_tocfunction(L, -1))(L);',
  '  lua_CFunction cf;\n  lua_getfenv(L, 1);\n  lua_getfield(L, -1, "__close");\n  cf = lua_tocfunction(L, -1);\n  return cf ? cf(L) : 0;  /* tu154 E1 */');
patch('liolib.c', 'E1+: (e) io.input/io.output with a bad argument keep the current default file',
  '      if (*pf == NULL)\n        fileerror(L, 1, filename);\n    }\n    else {\n      tofile(L);  /* check that it\'s a valid file handle */\n      lua_pushvalue(L, 1);\n    }',
  '      if (*pf == NULL) {\n        fileerror(L, 1, filename);\n        return 0;  /* tu154 E1 */\n      }\n    }\n    else {\n      tofile(L);  /* check that it\'s a valid file handle */\n      if (lua_tu154errpending(L)) return 0;  /* tu154 E1 */\n      lua_pushvalue(L, 1);\n    }');
// 0.1.14: an error raised by a count / line hook (the shim's "runaway" budget) left a loop of plain arithmetic running, since no instruction after traceexec checks the pending error
patch('lvm.c', 'E1+: (f) stop at once after a hook raised an error (runaway budget)',
  '      traceexec(L, pc);\n      if (L->status == LUA_YIELD) {',
  '      traceexec(L, pc);\n      if (L->errpending) return;  /* tu154 E1: the hook raised an error */\n      if (L->status == LUA_YIELD) {');
const E1G = '  if (f == NULL) return 0;  /* tu154 E1: closed file */\n';
patch('liolib.c', 'E1+: (g) io.close / file:close of a closed file stops after the error',
  '  tofile(L);  /* make sure argument is a file */\n  return aux_close(L);',
  '  if (tofile(L) == NULL) return 0;  /* tu154 E1: closed file */\n  return aux_close(L);');
patch('liolib.c', 'E1+: (g) file:lines of a closed file', '  tofile(L);  /* check that it\'s a valid file handle */\n  aux_lines(L, 1, 0);',
  '  if (tofile(L) == NULL) return 0;  /* tu154 E1: closed file */\n  aux_lines(L, 1, 0);');
patch('liolib.c', 'E1+: (g) file:flush of a closed file', '  return pushresult(L, fflush(tofile(L)) == 0, NULL);',
  '  FILE *f = tofile(L);\n' + E1G + '  return pushresult(L, fflush(f) == 0, NULL);');
patch('liolib.c', 'E1+: (g) (io.flush)', '  return pushresult(L, fflush(getiofile(L, IO_OUTPUT)) == 0, NULL);',
  '  FILE *f = getiofile(L, IO_OUTPUT);\n' + E1G + '  return pushresult(L, fflush(f) == 0, NULL);');
patch('liolib.c', 'E1+: (g) the __close of a closed file does not call fclose(NULL)',
  '  FILE **p = tofilep(L);\n  int ok = (fclose(*p) == 0);',
  '  FILE **p = tofilep(L);\n  int ok;\n  if (*p == NULL) return 0;  /* tu154 E1: already closed */\n  ok = (fclose(*p) == 0);');
// LuaJIT compatibility: bytes >= 0x80 are identifier letters, as in LuaJIT's lexer (lj_char.h marks 0x80-0xFF as identifier characters).
patch('llex.c', 'LuaJIT compat: bytes >= 0x80 start an identifier',
  '        else if (isalpha(ls->current) || ls->current == \'_\') {',
  '        else if (isalpha(ls->current) || ls->current == \'_\' || ls->current >= 0x80) {  /* tu154: LuaJIT identifiers */');
patch('llex.c', 'LuaJIT compat: bytes >= 0x80 continue an identifier',
  '          } while (isalnum(ls->current) || ls->current == \'_\');',
  '          } while (isalnum(ls->current) || ls->current == \'_\' || ls->current >= 0x80);  /* tu154 */');
const md = ['# tu154 patches to Lua 5.1.5', '', 'Source: `vendor\\src\\lua-5.1.5\\src` (lua-5.1.5.tar.gz, 221,213 bytes, SHA-256',
  '2640fc56a795f29d28ef15e13c34a47e223960b0240e8cb0a82d9b0738695333, MIT, see COPYRIGHT). Generated by `vm\\patch_lua.mjs`;',
  'every patched line is marked `tu154`. `lua.c`, `luac.c`, `print.c` are not used.', '', ...log, ''];
fs.writeFileSync(path.join(OUT, 'PATCHES.md'), md.join('\n'));
console.log('patched', log.length, 'sites into', OUT);
