import math, os, re, sys
import openpyxl
XLSX = r"C:\MSFS 2024 SDK\Documentation\public\files\MSFS_Turbojet_Static_Performance_Tool_ver1.xlsx"
class XlErr(Exception):
    pass
class Err:
    def __init__(self, msg): self.msg = msg
    def __repr__(self): return "#ERR(" + self.msg + ")"
TOK = re.compile(r"""\s*(?:
  (?P<num>\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)
 |(?P<str>"(?:[^"]|"")*")
 |(?P<ref>(?:(?:'[^']+'|[A-Za-z_][\w\.]*)!)?\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)(?![\w\(])
 |(?P<fn>[A-Za-z_][\w\.]*)\(
 |(?P<id>[A-Za-z_][\w\.]*)
 |(?P<op><>|<=|>=|[-+*/^&=<>%(),])
)""", re.X)
def tokenize(s):
    out, i = [], 0
    while i < len(s):
        m = TOK.match(s, i)
        if not m or m.end() == i: raise ValueError("cannot tokenize %r at %d" % (s, i))
        i = m.end()
        k = m.lastgroup
        out.append((k, m.group(k)))
    return out
def num(v):
    if isinstance(v, Err): raise XlErr(v.msg)
    if v is None or v == "": return 0.0
    if isinstance(v, bool): return 1.0 if v else 0.0
    if isinstance(v, (int, float)): return float(v)
    raise XlErr("#VALUE! %r" % (v,))
class Book:
    def __init__(self, path=XLSX):
        wf = openpyxl.load_workbook(path)
        wv = openpyxl.load_workbook(path, data_only=True)
        self.vals, self.code, self.cached = {}, {}, {}
        for ws in wf:
            for row in ws.iter_rows():
                for c in row:
                    if c.value is None: continue
                    key = (ws.title, c.coordinate)
                    f = c.value.text if hasattr(c.value, "text") else c.value
                    if isinstance(f, str) and f.startswith("="):
                        self.code[key] = self.compile(f[1:], ws.title)
                        self.cached[key] = wv[ws.title][c.coordinate].value
                    else:
                        self.vals[key] = c.value
        self.memo = {}
    def compile(self, src, sheet):
        toks = tokenize(src)
        pos = [0]
        def peek(): return toks[pos[0]] if pos[0] < len(toks) else (None, None)
        def take(): t = toks[pos[0]]; pos[0] += 1; return t
        def isop(*o): k, v = peek(); return k == "op" and v in o
        def cmp_():
            l = cat()
            while isop("=", "<>", "<", ">", "<=", ">="):
                op = take()[1]; r = cat(); l = (lambda l, r, op: lambda: compare(op, l(), r()))(l, r, op)
            return l
        def cat():
            l = add()
            while isop("&"):
                take(); r = add(); l = (lambda l, r: lambda: text(l()) + text(r()))(l, r)
            return l
        def add():
            l = mul()
            while isop("+", "-"):
                op = take()[1]; r = mul()
                l = (lambda l, r, op: lambda: num(l()) + num(r()) if op == "+" else num(l()) - num(r()))(l, r, op)
            return l
        def mul():
            l = pw()
            while isop("*", "/"):
                op = take()[1]; r = pw()
                l = (lambda l, r, op: lambda: num(l()) * num(r()) if op == "*" else div(num(l()), num(r())))(l, r, op)
            return l
        def pw():
            l = un()
            while isop("^"):
                take(); r = un(); l = (lambda l, r: lambda: powr(num(l()), num(r())))(l, r)
            return l
        def un():
            if isop("-"):
                take(); e = un(); return lambda: -num(e())
            if isop("+"):
                take(); return un()
            e = prim()
            while isop("%"):
                take(); e = (lambda e: lambda: num(e()) / 100.0)(e)
            return e
        def prim():
            k, v = take()
            if k == "num":
                x = float(v); return lambda: x
            if k == "str":
                x = v[1:-1].replace('""', '"'); return lambda: x
            if k == "ref":
                if "!" in v:
                    sh, cell = v.rsplit("!", 1); sh = sh.strip("'")
                else:
                    sh, cell = sheet, v
                cell = cell.replace("$", "")
                if ":" in cell:
                    a, b = cell.split(":")
                    ca, ra = openpyxl.utils.cell.coordinate_from_string(a); cb, rb = openpyxl.utils.cell.coordinate_from_string(b)
                    rng = Rng(self, sh, openpyxl.utils.column_index_from_string(ca), ra, openpyxl.utils.column_index_from_string(cb), rb)
                    return lambda: rng
                key = (sh, cell)
                return lambda: self.get(key)
            if k == "id":
                u = v.upper()
                if u == "TRUE": return lambda: True
                if u == "FALSE": return lambda: False
                raise ValueError("identifier " + v)
            if k == "fn":
                args = []
                if not isop(")"):
                    args.append(cmp_())
                    while isop(","):
                        take(); args.append(cmp_())
                take()
                return func(v.upper().replace("_XLFN.", ""), args)
            if k == "op" and v == "(":
                e = cmp_(); take(); return e
            raise ValueError("unexpected %r in %r" % (v, src))
        e = cmp_()
        if pos[0] != len(toks): raise ValueError("trailing tokens in " + src)
        return e
    def get(self, key):
        if key in self.memo:
            v = self.memo[key]
        elif key in self.code:
            try: v = self.code[key]()
            except (XlErr, ZeroDivisionError, OverflowError, ValueError) as e: v = Err(str(e))
            self.memo[key] = v
        else:
            v = self.vals.get(key)
        if isinstance(v, Err): raise XlErr(v.msg)
        return v
    def value(self, sheet, cell):
        try: return self.get((sheet, cell))
        except XlErr as e: return Err(str(e))
    def recalc(self):
        self.memo = {}
        for key in self.code: self.value(*key)
class Rng:
    def __init__(self, book, sh, c1, r1, c2, r2):
        self.book, self.sh, self.c1, self.r1, self.c2, self.r2 = book, sh, c1, r1, c2, r2
        self.rows, self.cols = r2 - r1 + 1, c2 - c1 + 1
    def at(self, i, j):  # 1-based
        if not (1 <= i <= self.rows and 1 <= j <= self.cols): raise XlErr("#REF!")
        return self.book.get((self.sh, openpyxl.utils.get_column_letter(self.c1 + j - 1) + str(self.r1 + i - 1)))
    def flat(self):
        return [self.at(i, j) for i in range(1, self.rows + 1) for j in range(1, self.cols + 1)]
def text(v):
    if isinstance(v, bool): return "TRUE" if v else "FALSE"
    if isinstance(v, float) and v == int(v): return str(int(v))
    return "" if v is None else str(v)
def compare(op, a, b):
    if isinstance(a, str) or isinstance(b, str):
        a, b = text(a).lower(), text(b).lower()
    else:
        a, b = num(a), num(b)
    return {"=": a == b, "<>": a != b, "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b}[op]
def div(a, b):
    if b == 0: raise XlErr("#DIV/0!")
    return a / b
def powr(a, b):
    try: r = a ** b
    except ZeroDivisionError: raise XlErr("#DIV/0!")
    if isinstance(r, complex): raise XlErr("#NUM!")
    return r
def func(name, args):
    def truth(v):
        if isinstance(v, str): raise XlErr("#VALUE!")
        return bool(num(v))
    if name == "IF":
        return lambda: (args[1]() if truth(args[0]()) else (args[2]() if len(args) > 2 else False))
    if name == "AND": return lambda: all([truth(a()) for a in args])
    if name == "OR": return lambda: any([truth(a()) for a in args])
    if name == "MAX": return lambda: max(num(a()) for a in args)
    if name == "MIN": return lambda: min(num(a()) for a in args)
    if name == "ABS": return lambda: abs(num(args[0]()))
    if name == "INT": return lambda: float(math.floor(num(args[0]())))
    if name == "POWER": return lambda: powr(num(args[0]()), num(args[1]()))
    if name == "EXP": return lambda: math.exp(num(args[0]()))
    if name == "LN":
        def ln():
            x = num(args[0]())
            if x <= 0: raise XlErr("#NUM!")
            return math.log(x)
        return ln
    if name == "SQRT":
        def sq():
            x = num(args[0]())
            if x < 0: raise XlErr("#NUM!")
            return math.sqrt(x)
        return sq
    if name == "ISNUMBER":
        def isn():
            try: v = args[0]()
            except XlErr: return False
            return isinstance(v, (int, float)) and not isinstance(v, bool)
        return isn
    if name == "ISLOGICAL":
        def isl():
            try: v = args[0]()
            except XlErr: return False
            return isinstance(v, bool)
        return isl
    if name == "ROWS": return lambda: float(args[0]().rows)
    if name == "COLUMNS": return lambda: float(args[0]().cols)
    if name == "INDEX":
        def index():
            r = args[0]()
            i = int(num(args[1]()))
            j = int(num(args[2]())) if len(args) > 2 else None
            if j is None:
                if r.rows == 1: return r.at(1, i)
                if r.cols == 1: return r.at(i, 1)
                raise XlErr("#REF!")
            return r.at(i, j)
        return index
    if name == "MATCH":
        def match():
            x, r = args[0](), args[1]()
            t = int(num(args[2]())) if len(args) > 2 else 1
            vals = r.flat()
            if t == 0:
                for k, v in enumerate(vals):
                    if compare("=", v, x): return float(k + 1)
                raise XlErr("#N/A")
            xv, best = num(x), None
            for k, v in enumerate(vals):
                if not isinstance(v, (int, float)): break
                if (t > 0 and v <= xv) or (t < 0 and v >= xv): best = k + 1
                else: break
            if best is None: raise XlErr("#N/A")
            return float(best)
        return match
    if name == "CONCAT": return lambda: "".join(text(a()) for a in args)
    raise ValueError("function " + name)
# tool-level helpers
ROW = {"alt": 2, "isa": 3, "mach": 4, "throttle": 5, "ff_corr_src": 18, "ff_corr_dst": 19, "tas": 27, "n2": 81, "n1": 89,
       "gross": 98, "ram": 108, "net": 113, "ff": 75, "ok": 15, "itt": 126}
def solve(book, conditions, iters=60):
    # conditions: list of dict(alt_ft, isa, mach, throttle) -> one sheet column (C..W) each.
    n = len(conditions)
    assert n <= 21
    cols = [openpyxl.utils.get_column_letter(3 + i) for i in range(21)]
    for i in range(21):
        c = cols[i]
        if i < n:
            cnd = conditions[i]
            for r, v in ((2, cnd["alt_ft"]), (3, cnd.get("isa", 0)), (4, cnd["mach"]), (5, cnd["throttle"]), (9, 0), (10, 0), (11, 0), (12, 0), (13, 0)):
                book.code.pop(("Calculator", c + str(r)), None)  # the sheet derives some of these from the column to the left
                book.vals[("Calculator", c + str(r))] = float(v)
        else:
            for r in (2, 3, 4, 5):
                book.code.pop(("Calculator", cols[i] + str(r)), None)
                book.vals.pop(("Calculator", cols[i] + str(r)), None)
    sh = Sheet(book)
    lo0 = book.vals[("engine.cfg", "D%d" % sh.rows["idle_fuel_flow"])]
    hi0 = book.vals[("engine.cfg", "D%d" % sh.rows["fuel_flow_max"])]
    lo, hi = [float(lo0)] * n, [float(hi0)] * n
    for _ in range(iters):
        for i in range(n): book.vals[("Calculator", cols[i] + "19")] = (lo[i] + hi[i]) / 2
        book.recalc()
        for i in range(n):
            e = book.value("Calculator", cols[i] + "72")
            if isinstance(e, Err): continue
            if e > 0: lo[i] = (lo[i] + hi[i]) / 2
            else: hi[i] = (lo[i] + hi[i]) / 2
    for i in range(n): book.vals[("Calculator", cols[i] + "19")] = (lo[i] + hi[i]) / 2
    book.recalc()
    return [{k: book.value("Calculator", cols[i] + str(r)) for k, r in ROW.items()} | {"err": book.value("Calculator", cols[i] + "72")} for i in range(n)]
def selftest():
    b = Book()
    bad, tot = 0, 0
    b.recalc()
    for key, cached in b.cached.items():
        if key[0] != "Calculator" or cached is None: continue
        v = b.value(*key)
        tot += 1
        if isinstance(cached, (int, float)) and not isinstance(cached, bool):
            if isinstance(v, Err) or abs(v - cached) > 1e-6 * max(1, abs(cached)):
                bad += 1
                if bad <= 8: print("DIFF", key, "cached", cached, "got", v)
        elif isinstance(cached, str) and not str(v) == cached:
            bad += 1
            if bad <= 8: print("DIFF", key, "cached", cached, "got", v)
    print("selftest: %d formula cells compared with the tool's saved values, %d differ" % (tot, bad))
    return bad == 0
# engines.cfg -> the sheet's engine.cfg
def parse_cfg(path):
    # {key lower-case: raw string} of every section merged (the jet keys do not clash)
    out = {}
    for ln in open(path, encoding="utf-8"):
        ln = ln.split(";")[0].strip()
        if "=" in ln and not ln.startswith("["):
            k, v = ln.split("=", 1)
            out[k.strip().lower()] = v.strip()
    return out
def parse_table(raw):
    return [[float(x) for x in row.strip().split(":")] for row in raw.split(",")]
def _subdivide(axis, n):
    # grow a sorted axis to n points by halving the largest gaps (linear tables stay the same function)
    axis = sorted(set(axis))
    while len(axis) < n:
        gaps = [(axis[k + 1] - axis[k], k) for k in range(len(axis) - 1)]
        g, k = max(gaps)
        axis.insert(k + 1, axis[k] + g / 2)
    return axis
def _interp(ax, ys, x):
    if x <= ax[0]: return ys[0]
    if x >= ax[-1]: return ys[-1]
    for k in range(len(ax) - 1):
        if ax[k] <= x <= ax[k + 1]:
            return ys[k] + (ys[k + 1] - ys[k]) * (x - ax[k]) / (ax[k + 1] - ax[k]) if ax[k + 1] > ax[k] else ys[k]
def _col(letter): return openpyxl.utils.column_index_from_string(letter)
class Sheet:
    # writes cfg values into the tool's engine.cfg sheet
    def __init__(self, book):
        self.b = book
        self.rows = {}
        for (sh, cell), v in book.vals.items():
            if sh == "engine.cfg" and cell.startswith("A") and cell[1:].isdigit() and isinstance(v, str):
                self.rows[v.split(" (")[0].strip().lower()] = int(cell[1:])
    def put(self, r, col, v): self.b.vals[("engine.cfg", col + str(r))] = v
    def scalar(self, name, v):
        self.put(self.rows[name.lower()], "D", float(v))
    def reset_defaults(self):
        for name, r in self.rows.items():
            d = self.b.vals.get(("engine.cfg", "C" + str(r)))
            if isinstance(d, (int, float)) and not isinstance(self.b.vals.get(("engine.cfg", "D" + str(r))), str):
                self.put(r, "D", float(d))
    def table2d(self, name, rows):
        # rows: [[0, m1, m2..], [n, v, v..], ...] (cfg order) -> the sheet's block, axes grown to its size
        r0 = self.rows[name.lower()]
        label = self.b.vals[("engine.cfg", "D" + str(r0))]
        nr, nc = [int(x) for x in label.split("_")[1:3]]
        mach, n1 = rows[0][1:], [r[0] for r in rows[1:]]
        if len(n1) > nr - 1 or len(mach) > nc - 1:
            raise ValueError("%s: table of %d rows x %d columns (header included) is over the SDK maximum of %d x %d" %
                             (name, len(rows), len(rows[0]), nr, nc))
        grid = {r[0]: r[1:] for r in rows[1:]}
        machx, n1x = _subdivide(mach, nc - 1), _subdivide(n1, nr - 1)
        def val(a, m):
            col = [_interp(mach, grid[x], m) for x in n1]
            return _interp(n1, col, a)
        self.put(r0, "D", 0.0)
        for j, m in enumerate(machx): self.put(r0, openpyxl.utils.get_column_letter(5 + j), m)
        for i, a in enumerate(n1x):
            self.put(r0 + 1 + i, "D", a)
            for j, m in enumerate(machx): self.put(r0 + 1 + i, openpyxl.utils.get_column_letter(5 + j), val(a, m))
    def table1d(self, name, pairs):
        r0 = self.rows[name.lower()] + 1
        n = int(self.b.vals[("engine.cfg", "D" + str(r0 - 1))].split("_")[1])
        for i in range(n):
            for col in "DE": self.b.vals.pop(("engine.cfg", col + str(r0 + i)), None)
        for i, (x, y) in enumerate(pairs):
            self.put(r0 + i, "D", x); self.put(r0 + i, "E", y)
SCALARS = ["inlet_area", "low_idle_n2", "high_n2", "low_idle_n1", "high_n1", "static_thrust", "thrust_scalar", "min_n2_for_fuel_flow",
           "idle_fuel_flow", "high_fuel_flow", "fuel_flow_max", "fuel_flow_scalar", "use_n2_to_n1_table", "use_commanded_ne_table",
           "use_gross_thrust_on_fuelflow", "use_old_fuelflow_simvar", "reverser_available", "mach_influence_on_n1", "itt_peak_temperature",
           "egt_peak_temperature", "thrust_limit", "rated_n2_rpm", "oil_press_max", "oil_temp_heating_constant", "afterburner_available",
           "use_corrected_n2_from_ff_table", "fuel_flow_scalar_idle", "thrustspecificfuelconsumption", "min_throttle_limit", "reverser_mach_controlled"]
def load_cfg(book, cfg_path, airflow=None, overrides=None):
    sh = Sheet(book)
    sh.reset_defaults()
    cfg = parse_cfg(cfg_path)
    cfg.update({k.lower(): str(v) for k, v in (overrides or {}).items()})
    for k in SCALARS:
        if k in cfg and k in sh.rows: sh.scalar(k, cfg[k])
    if "high_idle_n1" in cfg: sh.scalar("high_idle_n1", cfg["high_idle_n1"])
    else: sh.scalar("high_idle_n1", cfg.get("low_idle_n1", 60))
    sh.scalar("use_commanded_ne_table", 0)
    book.vals[("Constants", "P9")] = float(cfg["full_throttle_commanded_n1"]) if "full_throttle_commanded_n1" in cfg else 100.0
    sh.table2d("n1_and_mach_on_thrust_table", parse_table(cfg["n1_and_mach_on_thrust_table"]))
    sh.table2d("n2_to_n1_table", parse_table(cfg["n2_to_n1_table"]))
    if "corrected_airflow_table" in cfg: sh.table2d("corrected_airflow_table", parse_table(cfg["corrected_airflow_table"]))
    elif airflow: sh.table2d("corrected_airflow_table", airflow)
    sh.table1d("JET_density_on_FF_table", parse_table(cfg["jet_density_on_ff_table"]) if "jet_density_on_ff_table" in cfg else [(0.0, 1.0)])
    return cfg
def kgf(lbf): return lbf * 0.45359237
def kn(lbf): return lbf * 0.0044482216
if __name__ == "__main__":
    if "--selftest" in sys.argv: sys.exit(0 if selftest() else 1)
    print(__doc__)
