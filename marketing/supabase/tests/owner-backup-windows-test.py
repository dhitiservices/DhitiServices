#!/usr/bin/env python3
"""Tests owner-backup.ps1 in PowerShell 7 on Linux, with made-up data: a local database that needs a password and shows a
TLS certificate, and a real terminal in which the answers are typed. Touches nothing else.
  PWSH=/path/to/pwsh python3 owner-backup-windows-test.py
It does not prove what only Windows has: PowerShell 5.1, icacls, the .cmd file and the Windows build of PostgreSQL."""
import glob, os, pathlib, pty, re, select, shutil, signal, socket, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
here = pathlib.Path(__file__).resolve().parent
PWSH = os.environ.get("PWSH") or shutil.which("pwsh")
BIN = sorted(glob.glob("/usr/lib/postgresql/*/bin"), key=lambda p: int(p.split("/")[4]))[-1]; MAJOR = BIN.split("/")[4]
DBPW, KEY = "db-secret \"a\\", "long enough key \"$1\\"   # quotes, a backslash, a space, a dollar sign
root = pathlib.Path(tempfile.mkdtemp(prefix="dhiti win ")); ROOT = os.getuid() == 0
AS = ["runuser", "-u", "postgres", "--"] if ROOT else []
def sh(a, **k): return subprocess.run(a, capture_output=True, text=True, **k)
def must(a, **k):
    r = sh(a, **k)
    if r.returncode: sys.exit(f"setup: {a[:4]}: {r.stderr[:500]}")
    return r.stdout
with socket.socket() as s: s.bind(("127.0.0.1", 0)); PORT = s.getsockname()[1]
ENV = {**os.environ, "PGPASSWORD": DBPW, "PGSSLMODE": "require"}
def sql(*a): return must(["psql", "-h", "localhost", "-p", str(PORT), "-U", "postgres", "-d", "postgres", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", *a], env=ENV)
def fp(): return sql("-f", str(here / "fingerprint.sql"))

def setup():
    c = root / "certs"; c.mkdir()
    for ca in ("ca", "other"): must(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", f"/CN=Test {ca}", "-keyout", str(c / f"{ca}.key"), "-out", str(c / f"{ca}.crt")])
    must(["openssl", "req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-keyout", str(c / "s.key"), "-out", str(c / "s.csr")])
    (c / "san").write_text("subjectAltName=DNS:localhost")
    must(["openssl", "x509", "-req", "-in", str(c / "s.csr"), "-CA", str(c / "ca.crt"), "-CAkey", str(c / "ca.key"), "-CAcreateserial", "-days", "2", "-extfile", str(c / "san"), "-out", str(c / "s.crt")])
    must(["openssl", "x509", "-in", str(c / "ca.crt"), "-outform", "DER", "-out", str(c / "ca.cer")])  # the other form a browser may save
    (root / "pw").write_text(DBPW + "\n"); app = root / "app"; (app / "tests").mkdir(parents=True)
    shutil.copy(here.parent / "owner-backup.ps1", app); shutil.copy(here / "fingerprint.sql", app / "tests")
    if ROOT: must(["chown", "-R", "postgres", str(root)])
    d = root / "db"
    must([*AS, f"{BIN}/initdb", "-D", str(d), "-U", "postgres", "-A", "scram-sha-256", f"--pwfile={root}/pw", "-E", "UTF8", "--locale=C.UTF-8"])
    with open(d / "postgresql.conf", "a") as f: f.write(f"\nport={PORT}\nlisten_addresses='localhost'\nunix_socket_directories=''\nfsync=off\nssl=on\nssl_cert_file='{c}/s.crt'\nssl_key_file='{c}/s.key'\n")
    must(["chmod", "600", str(c / "s.key")])
    subprocess.run([*AS, f"{BIN}/pg_ctl", "-D", str(d), "-l", str(root / "dblog"), "-w", "start"], check=True, stdout=subprocess.DEVNULL)
    sql("-f", str(here / "backup-fixture.sql")); sql("-c", "alter database postgres set extra_float_digits = 0")

def tools(name, **wrap):
    """PostgreSQL's programs, each writing down its arguments, and some of them spoiled."""
    b = root / name; b.mkdir()
    for x in os.listdir(BIN):
        t = b / x
        if x in ("psql", "pg_dump", "pg_restore", "initdb", "pg_ctl"):
            t.write_text(f'#!/bin/bash\nprintf "%s\\n" "$0 $*" >> "{root}/args"\nreal="{BIN}/{x}"\n' + wrap.get(x, 'exec "$real" "$@"') + "\n"); t.chmod(0o755)
        else: t.symlink_to(f"{BIN}/{x}")
    return str(b)

LINE = f"postgresql://postgres:[YOUR-PASSWORD]@localhost:{PORT}/postgres"
def run(name, answers, args=(), env=None, kill_at=None, cancel_at=None, home=None, limit=40):
    """Types each answer when its question shows. Returns (exit code, everything the terminal showed, home)."""
    home = home or root / ("home " + name); home.mkdir(exist_ok=True)
    if ROOT: shutil.chown(home, "postgres")
    e = {"PATH": "/usr/bin:/bin", "HOME": str(home), "USERPROFILE": str(home), "TERM": "dumb", "LANG": "C.UTF-8", "TZ": "Asia/Kolkata", "DHITI_BACKUP_TEST": "1", "DHITI_BACKUP_TEST_MAJOR": MAJOR, "POWERSHELL_TELEMETRY_OPTOUT": "1", "DOTNET_SYSTEM_GLOBALIZATION_INVARIANT": "1", "PGHOST": "wrong.example", "PGPASSFILE": "/nowhere", **(env or {})}
    e = {k: v for k, v in e.items() if v is not None}
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(root); a = [*AS, "env", "-i", *[f"{k}={v}" for k, v in e.items()], PWSH, "-NoProfile", "-File", str(root / "app/owner-backup.ps1"), *args]; os.execvp(a[0], a)
    seen, mark, todo, end, killed = "", 0, list(answers), time.time() + limit, False
    while time.time() < end:
        if select.select([fd], [], [], 0.2)[0]:
            try: b = os.read(fd, 65536)
            except OSError: break
            if not b: break
            for _ in range(b.count(b"\x1b[6n")): os.write(fd, b"\x1b[1;1R")  # PowerShell asks the terminal where the cursor is
            seen += re.sub(r"\x1b\[[0-9;?]*[a-zA-Z]", "", b.decode("utf8", "replace"))
        if todo and todo[0][0] in seen[mark:]:
            mark = len(seen); q, t = todo.pop(0); time.sleep(0.25); os.write(fd, (t + "\r").encode())
        if cancel_at and not killed and cancel_at in seen: time.sleep(1.5); killed = True; os.write(fd, b"\x03")
        if kill_at and not killed and kill_at in seen:
            time.sleep(1.5); killed = True
            for q in glob.glob("/proc/[0-9]*"):
                try:
                    if os.readlink(q + "/exe").endswith("/pwsh") and f"HOME={home}".encode() in open(q + "/environ", "rb").read().split(b"\0"): os.kill(int(q[6:]), signal.SIGKILL)
                except OSError: pass
    else:
        os.kill(pid, signal.SIGKILL); seen += "\n[test: took too long]"
    os.close(fd); _, st = os.waitpid(pid, 0)
    return os.waitstatus_to_exitcode(st), seen, home
def typed(pw=DBPW, line=LINE, key=(KEY, KEY)):
    return [("Paste that line", line), ("Database password", pw), *[("Password for the file" if i % 2 == 0 else "Once more", k) for i, k in enumerate(key)]]
def opts(name, b, cert="ca.crt"): return ["-PgBin", b, "-Certificate", str(root / "certs" / cert), "-Folder", str(root / ("home " + name) / "keep me")]
def left(home): return sorted(str(p.relative_to(home)) for p in home.rglob("*") if p.is_file() and not any(x in str(p) for x in (".cache", ".local", ".config")))
fails = []
def check(name, ok, out=""):
    print(("ok: " if ok else "FAILED: ") + name, flush=True)
    if not ok: fails.append(name); print("   " + out[-1500:].replace("\n", "\n   "))

def good():
    b = tools("bin good"); c, o, h = run("good", typed(), opts("good", b, "ca.cer")); k = h / "keep me"; enc = list(k.glob("*.enc"))
    check("a backup is made, restored, compared and locked", c == 0 and "ok: 5 tables and 10 kinds" in o and len(enc) == 1 and "no unlocked copy is left" in o, o)
    if not enc: return
    check("only the locked file, its check file and the note stay", [re.sub(r"\d", "0", x) for x in left(h)] == ["keep me/dhiti-0000-00-00-000000.dump.enc", "keep me/dhiti-0000-00-00-000000.dump.enc.check.txt", "keep me/dhiti-backup-folder.txt"], str(left(h)))
    check("the folder is closed to others", oct(k.stat().st_mode)[-3:] == "700")
    note = (k / (enc[0].name + ".check.txt")).read_text(); raw = enc[0].read_bytes()
    check("no password and no record on the screen, in a command or in the check file", not any(x in t for x in ("db-secret", "long enough", "Made Up") for t in (o, (root / "args").read_text(), note)) and b"Made Up" not in raw, o)
    r = subprocess.run(["openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "600000", "-pass", "env:K", "-in", str(enc[0])], capture_output=True, env={**os.environ, "K": KEY})
    n = subprocess.run([f"{BIN}/pg_restore", "--list"], input=r.stdout, capture_output=True).stdout.count(b"TABLE DATA public")
    check("openssl opens the same file without this script", n == 5, str(n))
    A = ["-PgBin", b, "-Folder", str(k), "-Check", str(enc[0])]; asked = "Password of the backup file"
    c, o, _ = run("good", [(asked, KEY)], A, home=h); check("-Check opens it, restores it and finds it the same, with no connection to the source", c == 0 and "opens and restores. 5 tables" in o and "Paste" not in o, o)
    c, o, _ = run("good", [(asked, "not the right key")], A, home=h); check("-Check: a wrong file password is refused", c == 1 and "file password is not right" in o, o)
    bad = bytearray(raw); bad[len(bad) // 2] ^= 1; enc[0].write_bytes(bad)
    c, o, _ = run("good", [], A, home=h); check("-Check: a damaged file is refused", c == 1 and "changed since it was made" in o, o); enc[0].write_bytes(raw)
    f = k / (enc[0].name + ".check.txt"); f.write_text(re.sub(r"(rows: companies\|)\d+", r"\g<1>299", note))
    c, o, _ = run("good", [(asked, KEY)], A, home=h); check("-Check: a copy that is not what was noted is refused, and the part is named", c == 1 and "rows: companies" in o and "not the same" in o, o)
    check("nothing unlocked is left after any of these", len(left(h)) == 3, str(left(h)))

def refused(name, title, words, answers=None, tool=None, cert="ca.crt", env=None, args=None, parts=()):
    b = tools("bin " + name, **(tool or {})); c, o, h = run(name, typed() if answers is None else answers, opts(name, b, cert) if args is None else args(b), env)
    check(title, c == 1 and words in o and all(x in o for x in parts) and not list(h.rglob("*.enc*")) and not list(h.rglob("*.dump")) and "Made Up" not in o and "db-secret" not in o, o + str(left(h)))

def killed():
    b = tools("bin killed", pg_restore='sleep 20; exec "$real" "$@"'); a = opts("killed", b); c, o, h = run("killed", typed(), a, kill_at="2 of 4"); w = h / "keep me/work"
    was = (w / "live.dump").exists() and (w / "db/postmaster.pid").exists(); subprocess.run(["pkill", "-f", "sleep 20"])
    (root / "bin killed/pg_restore").write_text(f'#!/bin/bash\nexec "{BIN}/pg_restore" "$@"\n'); pid = (w / "db/postmaster.pid").read_text().split()[0] if was else "0"
    c, o, _ = run("killed", typed(), a, home=h)
    check("a try that was cut off is stopped and cleared by the next one", was and c == 0 and not w.exists() and not os.path.exists(f"/proc/{pid}"), f"{was} {o}")

def cancelled():
    b = tools("bin cancelled", pg_restore='sleep 20; exec "$real" "$@"'); c, o, h = run("cancelled", typed(), opts("cancelled", b), cancel_at="2 of 4"); subprocess.run(["pkill", "-f", "sleep 20"])
    check("Ctrl+C says so, keeps nothing and clears the unlocked copy", "STOPPED: cancelled" in o and "ok:" not in o and left(h) == ["keep me/dhiti-backup-folder.txt"], o + str(left(h)))

def other():
    b = tools("bin other"); k = str(root / "home other/x")
    c, o, h = run("other", [("Paste that line", LINE), ("Database password", DBPW), ("Password for the file", "short"), ("Password for the file", "long enough \u00e9\u00e9\u00e9"), ("Password for the file", DBPW), ("Password for the file", KEY), ("Once more", "different one"), ("Password for the file", KEY), ("Once more", KEY)], opts("other", b))
    check("a file password that is short, not plain, the database password or mistyped is asked again", c == 0 and all(w in o for w in ("Too short.", "Use only a-z", "Not the database password", "Not the same.")), o)
    pf = root / "program files"; (pf / "PostgreSQL/9").mkdir(parents=True); (pf / "PostgreSQL/9/bin").symlink_to(BIN); (pf / f"PostgreSQL/{MAJOR}").mkdir(); (pf / f"PostgreSQL/{MAJOR}/bin").symlink_to(b); dl = h / "Downloads"; dl.mkdir(); shutil.copy(root / "certs/ca.crt", dl / "prod-ca-2021 (1).crt")
    c, o, _ = run("other", typed(), env={"ProgramFiles": str(pf)}, home=h); check("PostgreSQL, the certificate and the folder are found by themselves", c == 0 and len(list((h / "dhiti-backup").glob("*.enc"))) == 1, o)
    full = root / "home other/full"; full.mkdir(); (full / "mine.txt").write_text("x"); git = root / "home other/repo"; (git / ".git").mkdir(parents=True)
    for where, words in ((str(full), "already holds other files"), (str(git / "b"), "code repository"), (str(h / "OneDrive - Office" / "b"), "copied to"), ("//server/share", "on a network")):
        c, o, _ = run("other", [], ["-PgBin", b, "-Folder", where], home=h); check(f"refused folder: {words}", c == 1 and words in o, o)
    check("a folder with other files is left as it was", [p.name for p in full.iterdir()] == ["mine.txt"])
    nt = {"DHITI_BACKUP_TEST": None}
    c, o, _ = run("other", [], ["-PgBin", b], env=nt, home=h); check("outside a test only PostgreSQL 17 is accepted", (c == 1 and "PostgreSQL 17" in o) or MAJOR == "17", o)
    # the real address rules, with a version answer that fits
    b17 = tools("bin v17", pg_dump='if [ "$1" = --version ]; then echo "pg_dump (PostgreSQL) 17.9"; else exit 9; fi'); R = "yexxrcgxhwsopssfyylo"
    for line, words in ((f"postgresql://postgres.{'a' * 20}:[YOUR-PASSWORD]@aws-0-x.pooler.supabase.com:5432/postgres", "another project"), (f"postgresql://postgres.{R}:[YOUR-PASSWORD]@aws-0-x.pooler.supabase.com:6543/postgres", "not the Session pooler"), (f"postgresql://postgres.{R}:[YOUR-PASSWORD]@evil.example/pooler.supabase.com:5432/postgres", "not the connection line"), (f"postgresql://postgres.{R}:[YOUR-PASSWORD]@x.pooler.supabase.com.evil.example:5432/postgres", "not the Session pooler"), (f"postgresql://postgres.{R}:hunter2@aws-0-x.pooler.supabase.com:5432/postgres", "has a password in it")):
        c, o, _ = run("other", [("Paste that line", line)], ["-PgBin", b17, "-Certificate", str(root / "certs/ca.crt"), "-Folder", k], env=nt, home=h); check(f"refused line: {words}", c == 1 and words in o and "Database password" not in o, o)

try:
    setup(); before = fp()
    LOSE = f'"$real" "$@" && "{BIN}/psql" "${{@:1:8}}" -q -c \'delete from public."Zeta_items" where id = 7\' -c "drop policy visit on public.companies" -c "delete from public.channel_posts" -c "alter table public.companies disable row level security"'
    jobs = [good, killed, other,
        lambda: refused("wrongpw", "a wrong database password makes nothing", "password is not right", typed(pw="nope-nope-nope")),
        lambda: refused("wrongca", "a server that the certificate does not prove gets no password", "could not be proved", cert="other.crt"),
        lambda: refused("lost", "a copy that lost a row or a rule is refused", "not the same as the original", tool={"pg_restore": LOSE}, parts=("rows: Zeta_items", "rows: channel_posts", "policies", "row security")),
        lambda: refused("error", "a failed restore is refused, and its message is not shown", "could not be restored", tool={"pg_restore": 'echo "pg_restore: error: COPY companies, line 5: Made Up Tours" >&2; exit 1'}),
        lambda: refused("moved", "a database that changed meanwhile is refused", "Something changed", tool={"psql": f'f="{root}/seen"; case "$*" in *fingerprint.sql*) "$real" "$@" | if [ -e "$f" ]; then sed "s/^rows: companies|.*/rows: companies|301 x/"; else touch "$f"; cat; fi;; *) exec "$real" "$@";; esac'}),
        lambda: refused("empty", "a check that comes back empty is refused", "incomplete", tool={"psql": 'case "$*" in *fingerprint.sql*) exit 0;; *) exec "$real" "$@";; esac'}),
        lambda: refused("newer", "a newer live database is refused", "is version 18", tool={"psql": 'case "$*" in *server_version_num*) echo 180001;; *) exec "$real" "$@";; esac'}),
        lambda: refused("nocert", "a file that is no certificate is refused before any password", "not a certificate", answers=[], cert="san"), cancelled]
    if os.environ.get("ONLY"): jobs = [jobs[int(n)] for n in os.environ["ONLY"].split(",")]
    with ThreadPoolExecutor(4) as ex:
        for f in [ex.submit(j) for j in jobs]: f.result()
    check("the source database is unchanged", fp() == before)
finally:
    subprocess.run([*AS, f"{BIN}/pg_ctl", "-D", str(root / "db"), "-m", "immediate", "stop"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not fails: shutil.rmtree(root, ignore_errors=True)
    else: print("kept for a look:", root)
print(f"{len(fails)} failed"); sys.exit(bool(fails))
