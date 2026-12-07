# CLI commands

`scripts/place.mjs` exposes install, status, and uninstall without a plugin host. It is also the `pstack-se` bin declared by `package.json`.

## Sub-features

- Commands: `install`, `status`, `uninstall`.
- Options: `--home <dir>`, `--dry-run`, `--json`, and `--prefix <prefix>`.
- `status` writes nothing. `install --dry-run` and `uninstall --dry-run` write nothing.
- `--prefix se-` places folders such as `se-poteto-mode` while markers keep the canonical skill name.
- Bad commands or missing option values fail before touching a home.

## How to get to it (user POV)

From a source checkout: `node scripts/place.mjs install`. Through the package bin after installation: `pstack-se install`.

## Driving it with the CLI

```text
node HOME_SH new claude opencode pi
node scripts/place.mjs status --home <home> --json
node scripts/place.mjs install --home <home> --prefix se- --json
node scripts/doctor.mjs --home <home>
node scripts/place.mjs uninstall --home <home> --prefix se- --json
```

Proof: status reports zero placed skills before install; install reports placed counts and doctor exits 0 with `0 broken, 0 stale`; uninstall reports those prefixed stubs removed. Snapshots prove status and dry runs wrote nothing.

## Gotchas

- Always pass a scratch `--home` in verification. The default is the real user's home by design.
- Prefixes must be empty or lowercase kebab-case as enforced by `validatePrefix`; the resulting skill folder name must remain valid and at most 64 characters.
- `uninstall` is prefix-scoped. Use the same prefix that install used.
