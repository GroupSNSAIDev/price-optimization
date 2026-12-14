"""Local Pricing Studio server: serves dashboard/ (as python -m http.server did) plus the weekly KVI upload.

  http://localhost:8050/studio/

API (localhost only)
  GET  /api/kvi/status            -> {"upload": true, "files": [...], "busy": false}
  POST /api/kvi/upload            body = the .xlsx bytes, header X-File-Name = the file name
       1. checks it is a KVI shopping report (sheet 'Rosto', header 'Lowest Price', article rows, store columns)
       2. survey date from the file name (dd.mm.yyyy), else from the sheet's store-date row
       3. saves it to raw/kvi_reports as 'KVI dd.mm.yyyy.xlsx'; a file of the same survey date is replaced (old copy kept in _replaced/)
       4. runs scripts/import_kvi_reports.py (clean + stack all weeks) and scripts/kvi_competitor_model.py (retrain + best prices)
       5. answers with what was read and the new summary; the page reloads data/kvi.json
  POST /api/kvi/remove            body {"file": name} -> moves that week to _removed/ and re-runs steps 4-5
  POST /api/kvi/replan            the whole price plan with the latest KVI prices, in the background (~10 min):
                                  allsku_optimise -> allsku_finalise -> allsku_checks -> build_studio_data --selection
Run:  python scripts/studio_server.py [port]      (default 8050)
"""
import json
import shutil
import subprocess
import sys
import threading
from collections import Counter
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import import_kvi_reports as kvi  # noqa: E402

RAW = ROOT / "raw" / "kvi_reports"
MAX_BYTES = 40 * 1024 * 1024
LOCK = threading.Lock()          # uploads / removals (fast: clean-up + KVI model)
PLAN_LOCK = threading.Lock()     # the price-plan update (slow); an upload never waits for it
STATE = {"busy": False, "step": ""}


def sheet_dates(path):
    """candidate survey dates from the sheet's store-date row (often copied or day/month swapped: both orders offered)"""
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        if "Rosto" not in wb.sheetnames and "Price Benchmark" in wb.sheetnames:   # Competitor Benchmarking 3.1.1-A
            d0 = kvi.bench_date(list(wb["Price Benchmark"].iter_rows(values_only=True, max_row=8)))
            if not list(wb["Price Benchmark"].iter_rows(values_only=True, max_row=12)):
                raise StopIteration
            return [d0] if d0 and d0 <= datetime.now() else []
        rows = list(wb["Rosto"].iter_rows(values_only=True, max_row=40))
    finally:
        wb.close()
    h = next(i for i, r in enumerate(rows) if r and "Lowest Price" in r)
    ds = [kvi.sheet_date(v) for v in rows[h + 1][19:] if v not in (None, "")]
    out = []
    for x, _ in Counter([x for x in ds if x]).most_common(3):
        for c in (x, _swap(x)):
            if c and c <= datetime.now() and c not in out:
                out.append(c)
    return out


def _swap(x):
    try:
        return x.replace(month=x.day, day=x.month) if x.day <= 12 else None
    except ValueError:
        return None


def files():
    out = []
    for f in RAW.glob("*.xlsx"):
        try:
            out.append({"file": f.name, "date": kvi.file_date(f.name).strftime("%Y-%m-%d")})
        except Exception:
            out.append({"file": f.name, "date": None})
    return sorted(out, key=lambda x: x["date"] or "")


PLAN = {"running": False, "step": "", "started": None, "finished": None, "ok": None, "error": "", "log": ""}
PLAN_STEPS = (("Optimising all prices (about 8 min)", ["allsku_optimise.py"]), ("Price list and rules", ["allsku_finalise.py"]),
              ("Checks", ["allsku_checks.py"]), ("Studio data", ["build_studio_data.py", "--selection"]), ("Monitoring", ["build_monitoring.py"]),
              ("Store class prices", ["class_prices.py"]))


def mtime(p):
    try:
        return datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
    except OSError:
        return None


def replan():
    """the whole price plan with the latest KVI prices: optimiser -> price list -> checks -> studio data"""
    PLAN.update(running=True, ok=None, error="", log="", started=datetime.now().strftime("%Y-%m-%d %H:%M"), finished=None)
    try:
        for step, args in PLAN_STEPS:
            PLAN["step"] = step
            p = subprocess.run([sys.executable, str(ROOT / "scripts" / args[0]), *args[1:]], cwd=ROOT, capture_output=True, text=True, timeout=7200)
            PLAN["log"] += f"== {step}" + chr(10) + p.stdout[-1500:]
            if p.returncode and args[0] != "allsku_checks.py":
                raise RuntimeError(f"{args[0]} failed: {p.stderr.strip().splitlines()[-1] if p.stderr.strip() else 'see log'}")
            if p.returncode:
                PLAN["error"] = "checks reported a FAIL: see analysis/allsku/checks.xlsx"
        PLAN["ok"] = not PLAN["error"]
    except Exception as e:
        PLAN.update(ok=False, error=str(e))
    finally:
        PLAN.update(running=False, step="", finished=datetime.now().strftime("%Y-%m-%d %H:%M"))
        PLAN_LOCK.release()


def rebuild():
    log = []
    for step, script in (("Cleaning all weeks", "import_kvi_reports.py"), ("Training the model", "kvi_competitor_model.py")):
        STATE["step"] = step
        p = subprocess.run([sys.executable, str(ROOT / "scripts" / script)], cwd=ROOT, capture_output=True, text=True, timeout=1800)
        log.append(p.stdout[-3000:])
        if p.returncode:
            raise RuntimeError(f"{script} failed: {p.stderr.strip().splitlines()[-1] if p.stderr.strip() else 'see log'}")
    return log


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            super().log_message(fmt, *args)

    def end_headers(self):
        if self.path.startswith("/studio/data/") or self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, code, obj):
        b = json.dumps(obj, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith("/api/kvi/status"):
            return self.reply(200, {"upload": True, "files": files(), **STATE, "plan": PLAN,
                                    "kvi_built": mtime(ROOT / "clean" / "competitors" / "kvi_best_prices.parquet"),
                                    "plan_built": mtime(ROOT / "clean" / "allsku" / "price_list.parquet")})
        return super().do_GET()

    def do_POST(self):
        if self.client_address[0] not in ("127.0.0.1", "::1"):
            return self.reply(403, {"error": "uploads only from this computer"})
        n = int(self.headers.get("Content-Length") or 0)
        if self.path.startswith("/api/kvi/upload"):
            name = Path(self.headers.get("X-File-Name", "upload.xlsx")).name
            if not name.lower().endswith(".xlsx"):
                return self.reply(400, {"error": "send the KVI report as an .xlsx file"})
            if not 0 < n <= MAX_BYTES:
                return self.reply(400, {"error": "the file is empty or larger than 40 MB"})
            body = self.rfile.read(n)
            if not LOCK.acquire(blocking=False):
                return self.reply(409, {"error": "the previous upload is still being processed (about 30 seconds): try again in a moment"})
            try:
                STATE.update(busy=True, step="Checking the file")
                given = self.headers.get("X-Survey-Date")
                try:
                    given = datetime.strptime(given, "%Y-%m-%d") if given else None
                except ValueError:
                    return self.reply(400, {"error": "survey date must be YYYY-MM-DD"})
                return self.reply(*self.upload(name, body, given))
            finally:
                STATE.update(busy=False, step="")
                LOCK.release()
        if self.path.startswith("/api/kvi/replan"):
            if not PLAN_LOCK.acquire(blocking=False):
                return self.reply(409, {"error": "the price plan is already being updated"})
            threading.Thread(target=replan, daemon=True).start()     # releases PLAN_LOCK when done
            return self.reply(202, {"ok": True, "started": True})
        if self.path.startswith("/api/kvi/remove"):
            try:
                name = Path(json.loads(self.rfile.read(n) or b"{}").get("file", "")).name
            except ValueError:
                return self.reply(400, {"error": "bad request"})
            f = RAW / name
            if not name or not f.is_file():
                return self.reply(404, {"error": f"{name} is not in the KVI folder"})
            if not LOCK.acquire(blocking=False):
                return self.reply(409, {"error": "the previous upload is still being processed (about 30 seconds): try again in a moment"})
            try:
                STATE.update(busy=True, step="Removing")
                (RAW / "_removed").mkdir(exist_ok=True)
                shutil.move(str(f), str(RAW / "_removed" / f"{datetime.now():%Y%m%d-%H%M%S} {name}"))
                rebuild()
                return self.reply(200, {"ok": True, "removed": name})
            except Exception as e:
                return self.reply(500, {"error": str(e)})
            finally:
                STATE.update(busy=False, step="")
                LOCK.release()
        return self.reply(404, {"error": "unknown address"})

    def upload(self, name, body, given=None):
        tmp = RAW / "_incoming"
        tmp.mkdir(parents=True, exist_ok=True)
        tf = tmp / name
        tf.write_bytes(body)
        moved = []
        try:
            try:
                cand = sheet_dates(tf)                     # also proves it is a KVI report (sheet Rosto, 'Lowest Price' header)
            except KeyError:
                return 400, {"error": "this is not a KVI report: no sheet 'Price Benchmark' (Competitor Benchmarking 3.1.1-A) or 'Rosto' (Controlo Shopping)"}
            except StopIteration:
                return 400, {"error": "this is not a KVI report: no header row found ('Article code' / 'Lowest Price')"}
            if given:
                day, src = given, "date you entered"
            elif len(cand) == 1 and not _date(name) and _is_bench(tf):        # the benchmark template's own date is reliable
                day, src = cand[0], "benchmark date in the sheet"
            else:
                try:
                    day, src = kvi.file_date(name), "file name"
                except Exception:
                    return 422, {"need_date": True, "error": "the file name has no survey date (dd.mm.yyyy): choose the date",
                                 "suggest": [c.strftime("%Y-%m-%d") for c in cand],
                                 "loaded": [f["date"] for f in files() if f["date"]]}
            if day > datetime.now():
                return 400, {"error": f"survey date {day:%d %b %Y} is in the future: check the survey date"}
            final = RAW / f"KVI {day:%d.%m.%Y}.xlsx"
            chk = tmp / final.name
            shutil.move(str(tf), str(chk))
            d, own, stores = kvi.read(chk)                 # same reader as the clean-up script
            if kvi.file_date(final.name) != day:
                return 400, {"error": "internal: survey date could not be written in the file name"}
            comp = [s for s in stores if s != kvi.OWN]
            if d.empty or not comp:
                return 400, {"error": "no competitor prices found in the sheet (article rows with store prices)"}
            same = [f for f in RAW.glob("*.xlsx") if _date(f.name) == day]
            if same:
                (RAW / "_replaced").mkdir(exist_ok=True)
                for f in same:
                    dst = RAW / "_replaced" / f"{datetime.now():%Y%m%d-%H%M%S} {f.name}"
                    shutil.move(str(f), str(dst))
                    moved.append((dst, f))
            shutil.move(str(chk), str(final))
            try:
                rebuild()
            except Exception:
                final.unlink(missing_ok=True)                # put the folder back as it was and rebuild
                for dst, f in moved:
                    shutil.move(str(dst), str(f))
                try:
                    rebuild()
                except Exception:
                    pass
                raise
            summ = json.loads((ROOT / "dashboard" / "studio" / "data" / "kvi.json").read_text(encoding="utf-8"))["summary"]
            return 200, {"ok": True, "file": name, "saved_as": final.name, "survey_date": day.strftime("%d %b %Y"), "date_from": src,
                         "articles": int(d.Code.nunique()), "stores": len(comp), "prices": int(len(d)),
                         "promo": int(d.Marker.fillna("").str.upper().str.contains("PROMO").sum()),
                         "replaced": [f.name for _, f in moved], "summary": summ}
        except Exception as e:
            return 500, {"error": f"could not process the file: {e}"}
        finally:
            for f in tmp.glob("*"):
                try:
                    f.unlink()
                except OSError:
                    pass


def _is_bench(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True)
    try:
        return "Price Benchmark" in wb.sheetnames and "Rosto" not in wb.sheetnames
    finally:
        wb.close()


def _date(name):
    try:
        return kvi.file_date(name)
    except Exception:
        return None


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8050
    RAW.mkdir(parents=True, exist_ok=True)
    import socket

    class V6(ThreadingHTTPServer):
        address_family = socket.AF_INET6

    handler = partial(Handler, directory=str(ROOT / "dashboard"))
    srv = ThreadingHTTPServer(("127.0.0.1", port), handler)          # this computer only (IPv4 and IPv6 loopback)
    try:
        threading.Thread(target=V6(("::1", port), handler).serve_forever, daemon=True).start()
    except OSError:
        pass
    print(f"Pricing Studio on http://localhost:{port}/studio/  (KVI upload enabled; Ctrl+C to stop)", flush=True)
    srv.serve_forever()
