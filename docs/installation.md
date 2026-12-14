# Installation

Ways to install commitsmith. Back to the [README](../README.md).

## Installation

### Option A — Install from npm (recommended)

```bash
npm install -g @masgeek/commitsmith
# or
pnpm add -g @masgeek/commitsmith
```

Verify:

```bash
commitsmith --help
```

The same binary is also installed as `csmith` and `csm`, so any example in this
README works with the shorter names (e.g. `csm --split -y`).

### Option B — Local clone, installed globally via pnpm

```powershell
cd D:\Dev\js\commitsmith
pnpm add -g file:.
```

> `pnpm add -g .` (bare dot) fails on some pnpm/Windows setups with
> `ERR_PNPM_PACKAGE_MANAGER_ADD_RESOLVE_LATEST` (pnpm treats `.` as a
> registry package name instead of a local path). Use the explicit `file:`
> prefix as shown above. If that still fails, pack and install the
> tarball instead:
>
> ```powershell
> pnpm pack
> pnpm add -g ./commitsmith-1.0.0.tgz
> ```

This is a real install (not a live symlink) — after editing
`commitsmith.mjs`, re-run `pnpm add -g file:.` to pick up changes.

To remove either install method:

```bash
npm uninstall -g @masgeek/commitsmith
# or
pnpm remove -g commitsmith
```

### Option C — Install directly from GitHub (no npm publish needed)

Useful for trying an unpublished change, or if you don't want to wait for
a version bump on npm:

```bash
npm install -g github:masgeek/commitsmith
# or a specific branch/tag/commit:
npm install -g github:masgeek/commitsmith#main
npm install -g github:masgeek/commitsmith#1.2.0

# pnpm equivalent:
pnpm add -g github:masgeek/commitsmith
```

This clones and installs straight from the repo — no `.tgz`, no local
path juggling. Works the same as the npm-registry install once done;
`commitsmith` lands on your PATH either way.

### Option D — Git alias (no packaging)

```powershell
git config --global alias.aicommit '!node D:/Dev/js/commitsmith/commitsmith.mjs --commit'
git config --global alias.aicommit-split '!node D:/Dev/js/commitsmith/commitsmith.mjs --split --commit'
git config --global alias.aicommit-hunks '!node D:/Dev/js/commitsmith/commitsmith.mjs --split-hunks --commit'
git config --global alias.aicommit-group '!node D:/Dev/js/commitsmith/commitsmith.mjs --group --commit'
```

Then from any repo: `git aicommit`, `git aicommit-split`, `git aicommit-hunks`, `git aicommit-group`.

### Option E — Per-project npm script

Add to `package.json`:

```json
{
  "scripts": {
    "commit": "commitsmith",
    "commit:go": "commitsmith --commit",
    "commit:split": "commitsmith --split --commit",
    "commit:hunks": "commitsmith --split-hunks --commit",
    "commit:group": "commitsmith --group --commit",
    "commit:check": "commitsmith --check",
    "release-notes": "commitsmith --release-notes"
  }
}
```

(assumes the npm package is installed; use `node commitsmith.mjs` instead if running from a local clone)

This repo's own `package.json` ships these same scripts (`npm run commit`,
`commit:go`, `commit:split`, `commit:hunks`, `commit:group`, `commit:check`,
`release-notes`) for working on `commitsmith` itself, plus `npm test`, which
syntax-checks `commitsmith.mjs` and every module under `src/` (see
[Project structure](development.md#project-structure)).
