"""Run the installed pi CLI in a temporary terminal. Requires Python 3, pexpect and pi."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

import pexpect

REPO = Path(__file__).resolve().parents[1]
PI = shutil.which("pi")
ENTER, ESC, DOWN = "\r", "\x1b", "\x1b[B"


def seed(store, project):
    # Include an older record without summary/level and repeated titles with distinct IDs.
    project_id = hashlib.sha256(str(project.resolve()).encode()).hexdigest()
    directory = store / project_id
    directory.mkdir(parents=True)
    at = "2026-11-10T00:00:00Z"

    def fact(key, content, quote):
        return dict(id=key, title="Package check", content=content, category="procedure",
                    status="supported", createdAt=at, updatedAt=at,
                    sources=[dict(sessionId="smoke", seq=1, kind="tool", observedAt=at, quote=quote)])

    state = dict(schemaVersion=1, revision=1, projectId=project_id, parentRevision=None,
                 parentHash=None, createdAt=at, cursors={},
                 facts=[fact("cli", "Inspect the installed command.", "entrypoint discovered"),
                        fact("archive", "Inspect the packed archive.", "tarball inspected")],
                 wiki=[dict(id="commands", title="Installed commands", sourceIds=["cli"], links=["packaging"]),
                       dict(id="packaging", title="Packaging", sourceIds=["archive"], links=[])])
    revision = json.dumps(state).encode()
    (directory / "revision-1.json").write_bytes(revision)
    pointer = directory / "current.json"
    pointer.write_text(json.dumps(dict(revision=1, hash=hashlib.sha256(revision).hexdigest())))
    return pointer


def run():
    if PI is None:
        raise SystemExit("Install pi and add it to PATH before running this check.")
    with TemporaryDirectory() as tmp:
        base = Path(tmp)
        project = base / "project"
        cwd = project / "src"
        cwd.mkdir(parents=True)
        env = dict(os.environ, PI_CODING_AGENT_DIR=str(base / "agent"), TERM="xterm-256color",
                   DREAMING_STORAGE_DIRECTORY=str(base / "memory"), PI_OFFLINE="1")
        subprocess.run([PI, "install", str(REPO)], env=env, check=True)
        args = ["--offline", "--no-session", "--no-tools", "--no-context-files", "--no-approve",
                "--no-skills", "--no-mcp", "--tui-mode", "regular"]
        with pexpect.spawn(PI, args, cwd=str(cwd), env=env, encoding="utf-8",
                           dimensions=(32, 100), timeout=15) as term:
            def step(keys, text):
                term.send(keys)
                term.expect_exact(text)

            term.expect_exact("commands")
            step("/dream-trace" + ENTER, "历史经验")
            step(ENTER, "暂无可查阅的历史经验")
            term.send(DOWN)
            step(ENTER, "暂无 Wiki 主题页")

            pointer = seed(base / "memory", project)
            step(ENTER, "历史经验 · project")
            step("unknownentry", "没有匹配结果")
            step("\x15", "Package check")
            term.send("entrypoint")
            step(ENTER, "Inspect the installed command.")
            term.expect_exact("entrypoint discovered")
            step(ENTER, "相关主题与来源")
            step(ENTER, "Installed commands")
            step(ESC, "来源与证据")
            step(ESC, "历史经验 · project")
            step(ESC, "Dream Trace")
            step(ESC, "/src")

            step("/dream-trace" + ENTER, "历史经验")
            term.send(DOWN)
            step(ENTER, "Wiki 目录 · project")
            term.send("commands")
            step(ENTER, "Inspect the installed command.")
            step(ENTER, "相关主题与来源")
            step(ENTER, "Inspect the packed archive.")
            step(ESC, "Installed commands")
            step(ESC, "Wiki 目录 · project")
            original = pointer.read_bytes()
            pointer.write_text("invalid")
            step(ENTER, "Wiki 页面「Installed commands」加载失败")
            pointer.write_bytes(original)
            term.send(DOWN)
            step(ENTER, "Wiki 目录 · project")
            print("Verified history, Wiki, source links, related topics, empty results and recovery.")


if __name__ == "__main__":
    run()
