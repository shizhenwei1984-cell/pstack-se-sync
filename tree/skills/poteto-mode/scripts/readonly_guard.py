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


def run_git(repo, args, check=True, input_bytes=None):
    env = os.environ.copy()
    env["GIT_OPTIONAL_LOCKS"] = "0"
    try:
        result = subprocess.run(
            ["git", "-C", str(repo), "-c", "diff.autoRefreshIndex=false", *args],
            input=input_bytes,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            env=env,
        )
    except OSError as exc:
        raise GuardError(f"could not run git: {exc}") from exc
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
    result = run_git(repo, ["rev-parse", "--show-toplevel"], check=False)
    if result.returncode:
        raise GuardError("invalid repository")
    root_text = result.stdout.decode("utf-8", "surrogateescape").rstrip("\n")
    try:
        root = Path(root_text).resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise GuardError("invalid repository") from exc
    if root != repo:
        raise GuardError("repo_not_root")
    return repo


def head_sha(repo):
    result = run_git(repo, ["rev-parse", "--verify", "HEAD"], check=False)
    if result.returncode:
        return None
    return result.stdout.decode("ascii", "replace").strip()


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


def head_entries(repo, head):
    if head is None:
        return {}
    result = run_git(repo, ["ls-tree", "-r", "-z", head])
    entries = {}
    for record in zsplit(result.stdout):
        try:
            meta, path = record.split("\t", 1)
            mode, object_type, sha = meta.split()
        except ValueError as exc:
            raise GuardError("could not parse git tree") from exc
        entries[path] = {"mode": mode, "sha": sha, "type": object_type}
    return entries


def stage0_entry(entries):
    if len(entries) == 1 and entries[0]["stage"] == 0:
        return {"mode": entries[0]["mode"], "sha": entries[0]["sha"]}
    if entries:
        return {"mode": "conflict", "sha": ""}
    return None


def semantic_staged(index, head):
    staged = set()
    for path in set(index) | set(head):
        current = stage0_entry(index.get(path, []))
        previous = head.get(path)
        if current is None or previous is None:
            if current is not previous:
                staged.add(path)
        elif (current["mode"], current["sha"]) != (previous["mode"], previous["sha"]):
            staged.add(path)
    return staged


def semantic_differences(repo, index, head, has_head):
    staged = semantic_staged(index, head)
    statuses = {}
    for path in sorted(set(index) | set(head)):
        metadata = file_metadata(repo / path)
        index_entry = stage0_entry(index.get(path, []))
        head_entry = head.get(path)
        markers = []
        if not raw_worktree_matches(metadata, index_entry):
            markers.append("worktree-differs-from-index")
        if path in staged:
            markers.append("index-differs-from-head")
        if has_head:
            if not raw_worktree_matches(metadata, head_entry):
                markers.append("worktree-differs-from-head")
        elif index_entry is not None:
            markers.append("worktree-differs-from-head")
        if markers:
            statuses[path] = markers
    return set(statuses), statuses


def git_blob_sha1(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()


def raw_worktree_matches(metadata, entry):
    if entry is None:
        return metadata["type"] == "missing"
    if entry["mode"] == "conflict" or metadata["type"] == "missing":
        return False
    if entry["mode"] == "120000":
        return metadata["type"] == "symlink" and git_blob_sha1(os.fsencode(metadata["target"])) == entry["sha"]
    if entry["mode"] in {"100644", "100755"}:
        executable = bool(metadata["mode"] & 0o111) if metadata["mode"] is not None else False
        return (
            metadata["type"] == "file"
            and metadata.get("git_sha1") == entry["sha"]
            and executable == (entry["mode"] == "100755")
        )
    return False


def file_metadata(path, include_hash=True):
    try:
        info = os.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return {"type": "missing", "mode": None}
    except OSError as exc:
        raise GuardError(f"could not inspect {path}: {exc}") from exc
    mode = stat.S_IMODE(info.st_mode)
    if stat.S_ISLNK(info.st_mode):
        try:
            target = os.readlink(path)
        except OSError as exc:
            raise GuardError(f"could not read symlink {path}: {exc}") from exc
        return {"type": "symlink", "mode": mode, "target": target}
    if stat.S_ISREG(info.st_mode):
        record = {"type": "file", "mode": mode}
        if include_hash:
            digest = hashlib.sha256()
            git_digest = hashlib.sha1(f"blob {info.st_size}\0".encode("ascii"))
            try:
                with open(path, "rb") as handle:
                    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                        digest.update(chunk)
                        git_digest.update(chunk)
            except (FileNotFoundError, NotADirectoryError):
                return {"type": "missing", "mode": None}
            except OSError as exc:
                raise GuardError(f"could not read {path}: {exc}") from exc
            record["sha256"] = digest.hexdigest()
            record["git_sha1"] = git_digest.hexdigest()
        return record
    if stat.S_ISDIR(info.st_mode):
        return {"type": "directory", "mode": mode}
    return {"type": "other", "mode": mode}


def plain_tree_entries(root):
    records = {}

    def walk(current):
        try:
            with os.scandir(current) as scan:
                children = sorted(scan, key=lambda entry: entry.name)
        except OSError as exc:
            raise GuardError(f"could not inspect {current}: {exc}") from exc
        for child in children:
            path = Path(child.path)
            relative = path.relative_to(root).as_posix()
            metadata = file_metadata(path)
            records[relative] = metadata
            if metadata["type"] == "directory":
                walk(path)

    walk(root)
    return dict(sorted(records.items()))


def gitlink_metadata(path, seen):
    metadata = file_metadata(path, include_hash=False)
    if metadata["type"] != "directory":
        return metadata
    try:
        names = sorted(os.listdir(path))
    except OSError as exc:
        raise GuardError(f"could not inspect {path}: {exc}") from exc
    if ".git" not in names:
        return {"type": "gitlink_uninitialized", "mode": metadata["mode"], "entries": plain_tree_entries(path)}

    record = {"type": "gitlink", "mode": metadata["mode"], "head": head_sha(path)}
    result = run_git(path, ["rev-parse", "--show-toplevel"], check=False)
    if result.returncode:
        record["state_error"] = result.stderr.decode("utf-8", "replace").strip() or "git rev-parse failed"
        return record
    root_text = result.stdout.decode("utf-8", "surrogateescape").rstrip("\n")
    try:
        root = Path(root_text).resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        record["state_error"] = "gitlink root is unavailable"
        return record
    if root != path.resolve():
        record["state_error"] = "gitlink root mismatch"
        return record
    key = str(root)
    if key in seen:
        record["state_error"] = "recursive gitlink"
        return record
    record["state"] = capture_state(root, gitlink_seen=(*seen, key))
    return record


def tracked_metadata(repo, paths, statuses=None, include_hash=True, index=None, gitlink_seen=()):
    records = {}
    for path in sorted(paths):
        entries = index.get(path, []) if index else []
        if any(entry["mode"] == "160000" for entry in entries):
            metadata = gitlink_metadata(repo / path, gitlink_seen)
        else:
            metadata = file_metadata(repo / path, include_hash=include_hash)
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


def is_excluded(path, excluded):
    return excluded is not None and (path == excluded or path.startswith(f"{excluded}/"))


def ignored_paths(repo, paths):
    paths = sorted(set(paths))
    if not paths:
        return set()
    input_bytes = b"".join(os.fsencode(path) + b"\0" for path in paths)
    result = run_git(repo, ["check-ignore", "-z", "--stdin"], check=False, input_bytes=input_bytes)
    if result.returncode == 1:
        return set()
    if result.returncode:
        raise GuardError(result.stderr.decode("utf-8", "replace").strip() or "git check-ignore failed")
    return set(zsplit(result.stdout))


def capture_untracked_tree(repo, name, records, excluded):
    root_name = name.rstrip("/")
    if is_excluded(root_name, excluded):
        return
    root = repo / root_name
    root_metadata = file_metadata(root, include_hash=False)
    records[root_name] = root_metadata
    if root_metadata["type"] != "directory":
        if root_metadata["type"] == "file":
            records[root_name] = file_metadata(root)
        return

    def walk_error(error):
        raise GuardError(f"could not inspect {error.filename}: {error}") from error

    candidates = []
    for current, dirnames, filenames in os.walk(root, topdown=True, onerror=walk_error, followlinks=False):
        dirnames.sort()
        filenames.sort()
        for filename in list(dirnames):
            path = Path(current) / filename
            if not path.is_symlink():
                continue
            dirnames.remove(filename)
            relative = path.relative_to(repo).as_posix()
            if not is_excluded(relative, excluded):
                candidates.append((relative, path))
        for filename in filenames:
            path = Path(current) / filename
            relative = path.relative_to(repo).as_posix()
            if not is_excluded(relative, excluded):
                candidates.append((relative, path))
    ignored = ignored_paths(repo, [relative for relative, _ in candidates])
    for relative, path in candidates:
        if relative not in ignored:
            records[relative] = file_metadata(path)


def untracked_metadata(repo, names, exclude=None):
    records = {}
    excluded = relative_exclude(repo, exclude)
    for name in sorted(names):
        capture_untracked_tree(repo, name, records, excluded)
    return dict(sorted(records.items()))


def capture_state(repo, exclude=None, gitlink_seen=()):
    key = str(repo)
    if key not in gitlink_seen:
        gitlink_seen = (*gitlink_seen, key)
    head = head_sha(repo)
    index = index_entries(repo)
    head_tree = head_entries(repo, head)
    differing, statuses = semantic_differences(repo, index, head_tree, head is not None)
    untracked_names = set(zsplit(run_git(repo, ["ls-files", "--others", "--exclude-standard", "-z"]).stdout))
    return {
        "version": 1,
        "repo": str(repo),
        "head": head,
        "index_entries": index,
        "tracked_files": tracked_metadata(repo, index.keys(), index=index, gitlink_seen=gitlink_seen),
        "worktree_tracked": tracked_metadata(repo, differing, statuses, index=index, gitlink_seen=gitlink_seen),
        "untracked": untracked_metadata(repo, untracked_names, exclude),
    }


def valid_metadata(value):
    if not isinstance(value, dict):
        return False
    if not isinstance(value.get("type"), str):
        return False
    if "mode" not in value or (value["mode"] is not None and (not isinstance(value["mode"], int) or isinstance(value["mode"], bool))):
        return False
    if "sha256" in value and not isinstance(value["sha256"], str):
        return False
    if "target" in value and not isinstance(value["target"], str):
        return False
    if "status" in value and (
        not isinstance(value["status"], list) or any(not isinstance(item, str) for item in value["status"])
    ):
        return False
    return True


def valid_index_entries(value):
    if not isinstance(value, dict):
        return False
    for path, entries in value.items():
        if not isinstance(path, str) or not isinstance(entries, list):
            return False
        for entry in entries:
            if not isinstance(entry, dict):
                return False
            if not isinstance(entry.get("mode"), str) or not isinstance(entry.get("sha"), str):
                return False
            if not isinstance(entry.get("stage"), int) or isinstance(entry.get("stage"), bool):
                return False
    return True


def valid_metadata_section(value):
    return isinstance(value, dict) and all(
        isinstance(path, str) and valid_metadata(metadata) for path, metadata in value.items()
    )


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
    for key in ("repo", "head", "index_entries", "tracked_files", "worktree_tracked", "untracked"):
        if key not in data:
            raise GuardError("invalid baseline")
    if not isinstance(data["repo"], str) or not data["repo"]:
        raise GuardError("invalid baseline")
    if data["head"] is not None and not isinstance(data["head"], str):
        raise GuardError("invalid baseline")
    if not valid_index_entries(data["index_entries"]):
        raise GuardError("invalid baseline")
    for key in ("tracked_files", "worktree_tracked", "untracked"):
        if not valid_metadata_section(data[key]):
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
    compare_section("tracked_files", baseline.get("tracked_files"), current.get("tracked_files"), violations)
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
    except OSError as exc:
        write_json(sys.stderr, {"error": f"filesystem error: {exc}"})
        return 2


if __name__ == "__main__":
    sys.exit(main())
