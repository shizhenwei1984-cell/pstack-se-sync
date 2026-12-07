import json
import os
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
