"""Install and exercise the Go release candidate without publishing or tagging."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
MODULE = "github.com/inthhq/inth/packages/go"
SOURCE = ROOT / "packages/go"


def module_files():
    # A public checkout has already been filtered. In the source checkout
    # apply the public mirror's literal and regular-expression exclusions.
    config = ROOT / "inrepo.json"
    excludes = []
    if config.exists():
        mirrors = json.loads(config.read_text())["mirrors"]
        excludes = next(m["exclude"] for m in mirrors if m["name"] == "inth-public")
    patterns = [re.compile(p[1:-1]) for p in excludes if p.startswith("/") and p.endswith("/")]
    names = set(excludes)
    paths = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "packages/go"],
        cwd=ROOT, text=True,
    )
    for name in sorted(set(paths.split("\0")) - {""}):
        path = ROOT / name
        if not path.is_file() or path.is_symlink():
            continue
        rel = path.relative_to(SOURCE)
        if any((SOURCE / part / "go.mod").exists() for part in rel.parents if part != Path(".")):
            continue
        parts = [name, *(p.as_posix() for p in Path(name).parents)]
        if any(p in names or any(rx.search(p) for rx in patterns) for p in parts):
            continue
        yield rel


def assemble(proxy, version):
    dest = proxy / MODULE / "@v"
    dest.mkdir(parents=True)
    info = {"Version": version, "Time": "2026-12-16T00:00:00Z"}
    (dest / "list").write_text(version + "\n")
    (dest / f"{version}.info").write_text(json.dumps(info))
    with zipfile.ZipFile(dest / f"{version}.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for rel in module_files():
            data = (SOURCE / rel).read_bytes()
            if rel == Path("go.mod"):
                (dest / f"{version}.mod").write_bytes(data)
            archive.writestr(f"{MODULE}@{version}/{rel.as_posix()}", data)


def verify(root, proxy, version):
    consumer = root / "consumer"
    consumer.mkdir()
    env = {
        **os.environ, "GOWORK": "off", "GOTOOLCHAIN": "local", "GOFLAGS": "",
        "GOPROXY": proxy.as_uri(), "GOSUMDB": "off", "GONOPROXY": "none",
        "GOMODCACHE": str(root / "modules"), "GOPATH": str(root / "path"),
        "INTH_GO_CANDIDATE": version.removeprefix("v"),
    }
    for name in ("INTH_PROJECT_URL", "INTH_SECRET_KEY"):
        env.pop(name, None)

    def go(*args):
        result = subprocess.run(
            ["go", *args], text=True, cwd=consumer, env=env, stdout=subprocess.PIPE
        )
        if result.returncode:
            raise SystemExit(f"go {' '.join(args)} failed\n{result.stdout}")
        return result.stdout.strip()

    go("mod", "init", "example.org/worker")
    go("get", f"{MODULE}@{version}")
    env["GOPROXY"] = "off"
    metadata = json.loads(go("list", "-m", "-json", MODULE))
    if metadata["Version"] != version or "Replace" in metadata:
        raise SystemExit("Consumer did not install the requested module version")
    if go("list", "-f", "{{.Name}}", MODULE) != "inth":
        raise SystemExit("Package name must be inth")
    if len(go("list", "-m", "all").splitlines()) != 2:
        raise SystemExit("The Go SDK must have no third-party dependencies")
    installed = Path(go("list", "-m", "-f", "{{.Dir}}", MODULE))
    for file in ("LICENSE", "README.md", "AGENTS.md", "SKILL.md", "examples/worker/main.go",
                 "examples/worker/session.go", "example_test.go"):
        path = installed / file
        if not path.is_file() or not path.stat().st_size:
            raise SystemExit(f"Missing module file: {file}")
        if path.suffix == ".md":
            for link in re.findall(r"\]\(([^)]+)\)", path.read_text()):
                if "://" not in link and not (installed / link.split("#")[0]).exists():
                    raise SystemExit(f"Broken link in {file}: {link}")
    if f"go get {MODULE}@{version}" not in (installed / "README.md").read_text():
        raise SystemExit("The README install command must match the candidate version")
    go("doc", MODULE, "Client.CheckConsent")
    output = go("run", f"{MODULE}/examples/worker")
    print(output)
    if output != "Granted. Total recorded: 1\nWithdrawn. Total recorded: 1":
        raise SystemExit("Worker output differs from the quickstart")
    print(go("test", f"{MODULE}/..."))
    print(go("test", str(ROOT / "packages/server-protocol/contract_test.go")))
    print(f"Installed and tested {MODULE}@{version} offline, {metadata['Sum']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    version = re.search(r'^const Version = "([^"]+)"$', (SOURCE / "client.go").read_text(), re.M)
    if not version:
        parser.error("missing SDK version in client.go")
    parser.add_argument("--version", default=f"v{version[1]}")
    parser.add_argument("--proxy", type=Path, help="Keep the file proxy for an external trial")
    args = parser.parse_args()
    if not re.fullmatch(r"v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?", args.version):
        parser.error("expected a Go module version such as v0.1.0")
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        proxy = args.proxy.resolve() if args.proxy else root / "proxy"
        assemble(proxy, args.version)
        verify(root, proxy, args.version)
