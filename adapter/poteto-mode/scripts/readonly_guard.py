#!/usr/bin/env python3
"""Snapshot and check repository mutations without changing the repository."""

import argparse
import hashlib
import json
import os
import stat
import subprocess
import sys
from pathlib import Path


class GuardError(Exception):
    pass


class JsonArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        raise GuardError(f"usage: {message}")


def run_git(repo, args, check=True):
    result = subprocess.run(
        ["git", "-C", str(repo), *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if check and result.returncode:
        raise GuardError(result.stderr.decode("utf-8", "replace").strip() or "git command failed")
    return result


def zsplit(data):
    return [part.decode("utf-8", "surrogateescape") for part in data.split(b"\0") if part]


def validate_repo(path):
    try:
        repo = Path(path).expanduser().resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise GuardError("invalid repository") from exc
    if not repo.is_dir() or run_git(repo, ["rev-parse", "--git-dir"], check=False).returncode:
        raise GuardError("invalid repository")
    return repo


def head_sha(repo):
    result = run_git(repo, ["rev-parse", "--verify", "HEAD"], check=False)
    if result.returncode:
        return None
    return result.stdout.decode("ascii", "replace").strip()


def names_from_diff(repo, args):
    result = run_git(repo, [*args, "-z"])
    return set(zsplit(result.stdout))


def index_entries(repo):
    result = run_git(repo, ["ls-files", "-s", "-z"])
    entries = {}
    for record in zsplit(result.stdout):
        try:
            meta, path = record.split("\t", 1)
            mode, sha, stage = meta.split()
        except ValueError as exc:
            raise GuardError("could not parse git index") from exc
        entries.setdefault(path, []).append({"mode": mode, "sha": sha, "stage": int(stage)})
    for value in entries.values():
        value.sort(key=lambda entry: entry["stage"])
    return dict(sorted(entries.items()))


def file_metadata(path):
    try:
        info = os.lstat(path)
    except FileNotFoundError:
        return {"type": "missing", "mode": None}
    mode = stat.S_IMODE(info.st_mode)
    if stat.S_ISLNK(info.st_mode):
        return {"type": "symlink", "mode": mode, "target": os.readlink(path)}
    if stat.S_ISREG(info.st_mode):
        digest = hashlib.sha256()
        with open(path, "rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(chunk)
        return {"type": "file", "mode": mode, "sha256": digest.hexdigest()}
    return {"type": "other", "mode": mode}


def tracked_metadata(repo, paths, statuses=None):
    records = {}
    for path in sorted(paths):
        metadata = file_metadata(repo / path)
        if statuses:
            metadata["status"] = statuses[path]
        records[path] = metadata
    return records


def relative_exclude(repo, exclude):
    if exclude is None:
        return None
    try:
        return exclude.resolve().relative_to(repo).as_posix()
    except ValueError:
        return None


def capture_state(repo, exclude=None):
    head = head_sha(repo)
    index = index_entries(repo)
    unstaged = names_from_diff(repo, ["diff", "--name-only"])
    if head is None:
        staged = set(index)
        from_head = set(index)
    else:
        staged = names_from_diff(repo, ["diff", "--cached", "--name-only"])
        from_head = names_from_diff(repo, ["diff", "--name-only", "HEAD"])
    differing = unstaged | staged | from_head
    statuses = {}
    for path in differing:
        markers = []
        if path in unstaged:
            markers.append("worktree-differs-from-index")
        if path in staged:
            markers.append("index-differs-from-head")
        if path in from_head:
            markers.append("worktree-differs-from-head")
        statuses[path] = markers
    untracked_names = set(zsplit(run_git(repo, ["ls-files", "--others", "--exclude-standard", "-z"]).stdout))
    excluded = relative_exclude(repo, exclude)
    if excluded:
        untracked_names.discard(excluded)
    return {
        "version": 1,
        "repo": str(repo),
        "head": head,
        "index_entries": index,
        "worktree_tracked": tracked_metadata(repo, differing, statuses),
        "untracked": tracked_metadata(repo, untracked_names),
    }


def load_baseline(path):
    try:
        baseline_path = Path(path).expanduser().resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise GuardError("missing baseline") from exc
    try:
        data = json.loads(baseline_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise GuardError("invalid baseline") from exc
    if not isinstance(data, dict) or data.get("version") != 1:
        raise GuardError("invalid baseline")
    for key in ("repo", "head", "index_entries", "worktree_tracked", "untracked"):
        if key not in data:
            raise GuardError("invalid baseline")
    return baseline_path, data


def compare_section(section, before, after, violations):
    if not isinstance(before, dict) or not isinstance(after, dict):
        violations.append({"path": "", "kind": f"{section}_invalid", "detail": "snapshot section is not an object"})
        return
    for path in sorted(set(before) | set(after)):
        old = before.get(path)
        new = after.get(path)
        if old == new:
            continue
        if old is None:
            detail = "entry appeared"
        elif new is None:
            detail = "entry disappeared or reverted"
        else:
            detail = "entry changed"
        violations.append({"path": path, "kind": f"{section}_changed", "detail": detail})


def compare_states(baseline, current):
    violations = []
    head_changed = baseline.get("head") != current.get("head")
    compare_section("index", baseline.get("index_entries"), current.get("index_entries"), violations)
    compare_section("worktree_tracked", baseline.get("worktree_tracked"), current.get("worktree_tracked"), violations)
    compare_section("untracked", baseline.get("untracked"), current.get("untracked"), violations)
    if head_changed:
        violations.insert(0, {"path": "HEAD", "kind": "head_changed", "detail": "HEAD moved"})
    return head_changed, violations


def write_json(stream, data):
    stream.write(json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n")


def parse_args(argv):
    parser = JsonArgumentParser(description="Detect unauthorized writes in a read-only worker repository.")
    subparsers = parser.add_subparsers(dest="command", required=True)
    snapshot = subparsers.add_parser("snapshot")
    snapshot.add_argument("--repo", required=True)
    snapshot.add_argument("--out", required=True)
    check = subparsers.add_parser("check")
    check.add_argument("--repo", required=True)
    check.add_argument("--baseline", required=True)
    return parser.parse_args(argv)


def main(argv=None):
    try:
        args = parse_args(argv)
        repo = validate_repo(args.repo)
        if args.command == "snapshot":
            out = Path(args.out).expanduser().resolve()
            state = capture_state(repo, exclude=out)
            try:
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            except OSError as exc:
                raise GuardError(f"could not write baseline: {exc}") from exc
            write_json(sys.stdout, {"ok": True, "baseline": str(out)})
            return 0

        baseline_path, baseline = load_baseline(args.baseline)
        if str(repo) != baseline["repo"]:
            raise GuardError("repository mismatch")
        current = capture_state(repo, exclude=baseline_path)
        head_changed, violations = compare_states(baseline, current)
        if violations:
            write_json(sys.stdout, {"ok": False, "head_changed": head_changed, "violations": violations})
            return 1
        write_json(sys.stdout, {"ok": True, "violations": []})
        return 0
    except GuardError as exc:
        write_json(sys.stderr, {"error": str(exc)})
        return 2


if __name__ == "__main__":
    sys.exit(main())
