# Notice

This independent super.engineering build is maintained by shizhenwei1984-cell. It is adapted from the [Orca port by Tauri-EPO](https://github.com/Tauri-EPO/pstack-orca) and the downstream Orca sync packaging lineage by yohaneowo, used under the MIT license.

This is a community port. It is not made, reviewed, or endorsed by Lauren Tan, Cursor, super.engineering, the Orca team, Tauri-EPO, or yohaneowo.

`tree/` is generated from [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan, MIT license. `tree/VERSION` names the pstack version and the `cursor/plugins` commit it came from. The only changes are the ones `scripts/build-tree.mjs` makes: one adapter line added under the title of each skill that uses Cursor names, links to files the tree leaves out pointed at GitHub, `docs/harness/se.md` and `docs/harness/enhancements.md` added, the poteto-mode overlay applied, and the guide images and the `statechart` test corpus left out to keep the bundle small.

`scripts/build-tree.mjs` is adapted from `scripts/generate-pstack-harness-trees.mjs` in the same repository, MIT license.

Five skills in `tree/skills/` (`grilling`, `diagnosing-bugs`, `writing-for-agents`, `research`, `wizard`) are copied unchanged from [mattpocock/skills](https://github.com/mattpocock/skills) by Matt Pocock, MIT license, at the commit `tree/VERSION` names. His license text is `tree/LICENSE.mattpocock-skills`. This is not made, reviewed, or endorsed by Matt Pocock.

`tree/skills/deslop` is copied unchanged from [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) by Cursor, MIT license, at the same commit as pstack. Its license text is `tree/LICENSE.cursor-team-kit`.

Report a problem with this super.engineering port here, not to pstack, super.engineering, Orca, or mattpocock/skills.
