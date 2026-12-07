import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "adapter/poteto-mode/scripts/readonly_guard.py"


class ReadonlyGuardTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.repo = Path(scratch.name) / "repo"
        self.repo.mkdir()
        self.git("init", "-q", "-b", "main")
        self.write("clean.txt", "clean\n")
        self.write("staged.txt", "base staged\n")
        self.write("unstaged.txt", "base unstaged\n")
        self.write("delete-me.txt", "delete me\n")
        self.git("add", ".")
        self.git("commit", "-qm", "base")

    def write(self, name, content):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def git(self, *args):
        return subprocess.check_output([
            "git", "-C", str(self.repo), "-c", "user.name=Test", "-c",
            "user.email=test@example.invalid", *args,
        ], text=True).strip()

    def run_guard(self, expected, *args):
        result = subprocess.run(
            [sys.executable, str(SCRIPT), *map(str, args)],
            cwd=self.repo, capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result

    def snapshot(self):
        baseline = self.repo / "baseline.json"
        result = self.run_guard(0, "snapshot", "--repo", self.repo, "--out", baseline)
        self.assertTrue(baseline.is_file(), result.stdout + result.stderr)
        return baseline, json.loads(baseline.read_text(encoding="utf-8"))

    def check(self, expected, baseline):
        result = self.run_guard(expected, "check", "--repo", self.repo, "--baseline", baseline)
        return json.loads(result.stdout)

    def make_dirty_baseline(self):
        self.write("staged.txt", "staged edit\n")
        self.git("add", "staged.txt")
        self.write("unstaged.txt", "unstaged edit\n")
        self.write("untracked.txt", "already here\n")
        return self.snapshot()

    def configure_upper_clean_filter(self):
        marker = self.repo.parent / "clean-filter-invoked"
        script = self.repo.parent / "clean-filter.sh"
        script.write_text(
            "#!/bin/sh\n"
            "tr '[:lower:]' '[:upper:]'\n"
            f"printf 'invoked\\n' >> {shlex.quote(str(marker))}\n",
            encoding="utf-8",
        )
        script.chmod(0o755)
        self.git("config", "filter.upper.clean", shlex.quote(str(script)))
        self.write(".gitattributes", "filtered.txt filter=upper\n")
        return marker

    def test_snapshot_and_check_never_execute_a_clean_filter(self):
        marker = self.configure_upper_clean_filter()
        self.write("filtered.txt", "base\n")
        self.git("add", ".gitattributes", "filtered.txt")
        self.git("commit", "-qm", "add filtered file")
        self.write("filtered.txt", "abc\n")
        self.git("add", "filtered.txt")
        marker.unlink(missing_ok=True)

        baseline, _ = self.snapshot()
        self.assertFalse(marker.exists(), "snapshot executed the configured clean filter")
        self.check(0, baseline)
        self.assertFalse(marker.exists(), "check executed the configured clean filter")

    def test_detects_raw_filtered_worktree_change_that_cleans_to_same_bytes(self):
        marker = self.configure_upper_clean_filter()
        self.write("filtered.txt", "abc\n")
        self.git("add", ".gitattributes", "filtered.txt")
        self.git("commit", "-qm", "add filtered file")
        marker.unlink(missing_ok=True)
        baseline, _ = self.snapshot()

        self.write("filtered.txt", "aBc\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "filtered.txt" for v in report["violations"]))

    def test_snapshot_of_existing_dirty_state_checks_clean_when_unchanged(self):
        baseline, data = self.make_dirty_baseline()
        self.assertEqual(data["version"], 1)
        self.assertEqual(data["repo"], str(self.repo.resolve()))
        self.assertRegex(data["head"], r"^[0-9a-f]{40}$")
        self.assertIn("staged.txt", data["index_entries"])
        self.assertIn("staged.txt", data["worktree_tracked"])
        self.assertIn("unstaged.txt", data["worktree_tracked"])
        self.assertEqual(data["untracked"]["untracked.txt"]["type"], "file")
        report = self.check(0, baseline)
        self.assertEqual(report, {"ok": True, "violations": []})

    def test_detects_new_unstaged_edit_to_previously_clean_file(self):
        baseline, _ = self.snapshot()
        self.write("clean.txt", "unauthorized edit\n")
        report = self.check(1, baseline)
        self.assertFalse(report["ok"])
        self.assertTrue(any(v["path"] == "clean.txt" for v in report["violations"]))

    def test_detects_further_edit_and_revert_of_previously_dirty_file(self):
        baseline, _ = self.make_dirty_baseline()
        self.write("unstaged.txt", "further edit\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "unstaged.txt" for v in report["violations"]))

        self.write("unstaged.txt", "unstaged edit\n")
        self.check(0, baseline)
        self.write("unstaged.txt", "base unstaged\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "unstaged.txt" for v in report["violations"]))

    def test_detects_tracked_delete_mode_change_and_index_change(self):
        baseline, _ = self.snapshot()
        os.unlink(self.repo / "delete-me.txt")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "delete-me.txt" for v in report["violations"]))

        self.write("delete-me.txt", "delete me\n")
        self.check(0, baseline)
        os.chmod(self.repo / "clean.txt", 0o755)
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "clean.txt" for v in report["violations"]))

        os.chmod(self.repo / "clean.txt", 0o644)
        self.write("clean.txt", "staged unauthorized\n")
        self.git("add", "clean.txt")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "clean.txt" and v["kind"] == "index_changed" for v in report["violations"]))

    def test_detects_untracked_create_edit_delete_and_symlink_change(self):
        baseline, _ = self.make_dirty_baseline()
        self.write("new-untracked.txt", "new\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "new-untracked.txt" for v in report["violations"]))
        os.unlink(self.repo / "new-untracked.txt")

        self.write("untracked.txt", "edited\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "untracked.txt" for v in report["violations"]))

        self.write("untracked.txt", "already here\n")
        os.unlink(self.repo / "untracked.txt")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "untracked.txt" for v in report["violations"]))

    @unittest.skipUnless(hasattr(os, "symlink"), "symlinks unavailable")
    def test_detects_tracked_and_untracked_symlink_mutations(self):
        os.symlink("clean.txt", self.repo / "tracked-link")
        self.git("add", "tracked-link")
        self.git("commit", "-qm", "add symlink")
        os.symlink("clean.txt", self.repo / "untracked-link")
        baseline, data = self.snapshot()
        self.assertEqual(data["worktree_tracked"], {})
        self.assertEqual(data["untracked"]["untracked-link"]["type"], "symlink")

        os.unlink(self.repo / "untracked-link")
        os.symlink("staged.txt", self.repo / "untracked-link")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "untracked-link" for v in report["violations"]))

    def test_detects_head_moving(self):
        baseline, _ = self.snapshot()
        self.write("clean.txt", "committed unauthorized\n")
        self.git("add", "clean.txt")
        self.git("commit", "-qm", "unauthorized commit")
        report = self.check(1, baseline)
        self.assertTrue(report["head_changed"])
        self.assertFalse(report["ok"])

    def test_unborn_branch_has_null_head(self):
        newborn = self.repo.parent / "newborn"
        newborn.mkdir()
        subprocess.check_output(["git", "-C", str(newborn), "init", "-q", "-b", "main"])
        baseline = self.repo.parent / "newborn-baseline.json"
        self.run_guard(0, "snapshot", "--repo", newborn, "--out", baseline)
        data = json.loads(baseline.read_text(encoding="utf-8"))
        self.assertIsNone(data["head"])
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "check", "--repo", newborn, "--baseline", baseline],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_snapshot_and_check_preserve_index_bytes_and_mtime_after_stat_change(self):
        target = self.repo / "clean.txt"
        stat = target.stat()
        os.utime(target, ns=(stat.st_atime_ns + 3_000_000_000, stat.st_mtime_ns + 3_000_000_000))
        index = self.repo / ".git" / "index"
        before_bytes = index.read_bytes()
        before_mtime = index.stat().st_mtime_ns

        baseline, _ = self.snapshot()
        self.assertEqual(index.read_bytes(), before_bytes)
        self.assertEqual(index.stat().st_mtime_ns, before_mtime)
        self.check(0, baseline)
        self.assertEqual(index.read_bytes(), before_bytes)
        self.assertEqual(index.stat().st_mtime_ns, before_mtime)

    def test_subdirectory_repo_is_rejected_as_not_the_worktree_root(self):
        subdir = self.repo / "subdir"
        subdir.mkdir()
        result = self.run_guard(2, "snapshot", "--repo", subdir, "--out", self.repo.parent / "subdir-baseline.json")
        self.assertEqual(json.loads(result.stderr)["error"], "repo_not_root")

    def test_detects_mutation_inside_existing_nested_git_repo(self):
        nested = self.repo / "nested-repo"
        nested.mkdir()
        subprocess.check_output(["git", "-C", str(nested), "init", "-q", "-b", "main"])
        (nested / "seed.txt").write_text("seed\n", encoding="utf-8")
        subprocess.check_output([
            "git", "-C", str(nested), "-c", "user.name=Test", "-c",
            "user.email=test@example.invalid", "add", ".",
        ])
        subprocess.check_output([
            "git", "-C", str(nested), "-c", "user.name=Test", "-c",
            "user.email=test@example.invalid", "commit", "-qm", "seed",
        ])
        baseline, data = self.snapshot()
        self.assertTrue(any(path.startswith("nested-repo") for path in data["untracked"]))

        (nested / "new.txt").write_text("unauthorized nested edit\n", encoding="utf-8")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"].startswith("nested-repo/") for v in report["violations"]))

    def test_outer_ignore_rules_apply_inside_collapsed_nested_git_repo(self):
        self.write(".gitignore", "nested-repo/ignored.txt\n")
        nested = self.repo / "nested-repo"
        nested.mkdir()
        subprocess.check_output(["git", "-C", str(nested), "init", "-q", "-b", "main"])
        self.write("nested-repo/ignored.txt", "ignored seed\n")
        self.write("nested-repo/keep.txt", "keep seed\n")
        baseline, data = self.snapshot()
        self.assertIn("nested-repo/keep.txt", data["untracked"])
        self.assertNotIn("nested-repo/ignored.txt", data["untracked"])

        self.write("nested-repo/ignored.txt", "ignored edit\n")
        self.check(0, baseline)
        self.write("nested-repo/keep.txt", "unauthorized nested edit\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "nested-repo/keep.txt" for v in report["violations"]))

    def test_detects_mode_change_when_core_filemode_is_false(self):
        self.git("config", "core.filemode", "false")
        baseline, _ = self.snapshot()
        os.chmod(self.repo / "clean.txt", 0o755)
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "clean.txt" for v in report["violations"]))

    def test_tracked_directory_replaced_by_file_is_a_json_violation_not_a_crash(self):
        self.write("folder/child.txt", "child\n")
        self.git("add", "folder/child.txt")
        self.git("commit", "-qm", "add folder child")
        baseline, _ = self.snapshot()

        shutil.rmtree(self.repo / "folder")
        self.write("folder", "replacement\n")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] in {"folder", "folder/child.txt"} for v in report["violations"]))

    def git_in(self, repo, *args):
        return subprocess.check_output([
            "git", "-C", str(repo), "-c", "user.name=Test", "-c",
            "user.email=test@example.invalid", *args,
        ], text=True).strip()

    def add_tracked_submodule(self):
        source = self.repo.parent / "submodule-source"
        source.mkdir()
        self.git_in(source, "init", "-q", "-b", "main")
        (source / "one.txt").write_text("one\n", encoding="utf-8")
        self.git_in(source, "add", ".")
        self.git_in(source, "commit", "-qm", "first")
        first = self.git_in(source, "rev-parse", "HEAD")
        (source / "one.txt").write_text("two\n", encoding="utf-8")
        self.git_in(source, "add", ".")
        self.git_in(source, "commit", "-qm", "second")
        second = self.git_in(source, "rev-parse", "HEAD")
        self.git("-c", "protocol.file.allow=always", "submodule", "add", str(source), "submod")
        self.git("commit", "-qm", "add submodule")
        return first, second

    def test_tracked_submodule_unchanged_passes(self):
        self.add_tracked_submodule()
        baseline, data = self.snapshot()
        self.assertIn("submod", data["tracked_files"])
        report = self.check(0, baseline)
        self.assertEqual(report, {"ok": True, "violations": []})

    def test_detects_tracked_submodule_checkout_moving(self):
        first, _ = self.add_tracked_submodule()
        baseline, _ = self.snapshot()
        self.git_in(self.repo / "submod", "checkout", "-q", first)
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "submod" for v in report["violations"]))

    def test_detects_tracked_submodule_file_edit(self):
        self.add_tracked_submodule()
        baseline, _ = self.snapshot()
        (self.repo / "submod" / "one.txt").write_text("dirty\n", encoding="utf-8")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "submod" for v in report["violations"]))

    def test_detects_file_created_inside_tracked_submodule(self):
        self.add_tracked_submodule()
        baseline, _ = self.snapshot()
        (self.repo / "submod" / "created.txt").write_text("created\n", encoding="utf-8")
        report = self.check(1, baseline)
        self.assertTrue(any(v["path"] == "submod" for v in report["violations"]))

    def test_malformed_baseline_section_types_are_exit_2_with_json_stderr(self):
        baseline, data = self.snapshot()
        original = json.loads(json.dumps(data))
        for key in ("index_entries", "worktree_tracked", "untracked"):
            with self.subTest(key=key):
                malformed = json.loads(json.dumps(original))
                malformed[key] = []
                baseline.write_text(json.dumps(malformed), encoding="utf-8")
                result = self.run_guard(2, "check", "--repo", self.repo, "--baseline", baseline)
                self.assertEqual(json.loads(result.stderr)["error"], "invalid baseline")

    def test_usage_invalid_repo_and_missing_baseline_are_exit_2_with_json_stderr(self):
        missing = self.repo.parent / "missing"
        result = self.run_guard(2, "snapshot", "--repo", missing, "--out", self.repo / "x.json")
        self.assertEqual(json.loads(result.stderr)["error"], "invalid repository")

        result = self.run_guard(2, "check", "--repo", self.repo, "--baseline", self.repo / "absent.json")
        self.assertEqual(json.loads(result.stderr)["error"], "missing baseline")

        result = self.run_guard(2, "check", "--repo", self.repo, "--baseline", self.write("bad.json", "not json"))
        self.assertIn("error", json.loads(result.stderr))


if __name__ == "__main__":
    unittest.main()
