// Returns the current Lua 5.1 GC phase (0 pause ..
#include "lua.h"
#include "lstate.h"
int tu154_gcstate(lua_State *L) { return L ? (int)G(L)->gcstate : -1; }
