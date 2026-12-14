# commitsmith

Minimal git commit message generator powered by a local [Ollama](https://ollama.com)
model, Ollama Cloud, OpenAI, Anthropic, or any OpenAI-compatible endpoint.

`commitsmith` talks to its model provider directly with a strict, structured
prompt — full control over the output format, no third-party prompt
templates or config-loading machinery in the way.

---

## Features

- Gitmoji-prefixed [Conventional Commits](https://www.conventionalcommits.org/)-style
  messages with a bulleted summary of concrete changes (see [Commit message
  format](https://github.com/masgeek/commitsmith/blob/main/docs/commits.md#commit-message-format))
- Structured JSON model output (reliable to parse — no prose-scraping)
- **Breaking change detection** — flips the leading gitmoji to 💥 and
  annotates the relevant bullet inline
- Four granularities:
  - one message for all staged changes
  - `--split` — auto-detects edits spread across multiple files that belong
    to the same logical change and merges them into one commit; everything
    else still gets one commit per file (pass `--no-group-detection` for the
    old strict one-commit-per-file behavior)
  - one commit **per logical diff hunk** (`--split-hunks`)
  - `--group` — the same relatedness detection as `--split`, without the
    single-file fallback
- **Multiple providers** — local Ollama (default), Ollama Cloud, OpenAI, Anthropic, Groq,
  OpenRouter, Google Gemini, Mistral, DeepSeek, or any other OpenAI-compatible endpoint
  (Together, a self-hosted vLLM/LM Studio server, etc.) — see [Providers](https://github.com/masgeek/commitsmith/blob/main/docs/providers-and-config.md#providers)
- `--check` — re-classifies the last commit's diff and warns if the message
  someone wrote by hand looks inconsistent (wrong type, missed breaking-change
  flag); exits non-zero, so it doubles as a CI/hook gate
- **Workflow helpers** — `--release` (bump + changelog + tag + push + GitHub Release),
  `--fixup` (attach staged changes to the commit they belong to), `--reword` (fix bad
  messages across a branch), `--standup`, a `--lint-commits` CI check with a ready-made
  GitHub Action, plus repo-style learning, scope inference and size warnings
  (see [One-command release](https://github.com/masgeek/commitsmith/blob/main/docs/releases.md#one-command-release---release))
- `--release-notes` — prints user-facing release-note bullets for the changes
  since the last git tag (or `--from <ref>`), compared against HEAD or a
  specified `--branch <ref>` — for pasting into store listings (Play Store,
  App Store, etc.); see [Release notes](https://github.com/masgeek/commitsmith/blob/main/docs/releases.md#release-notes)
- **A tidy changelog** — `--changelog` is built against `main`, never lists changelog or release
  bookkeeping commits, can merge related commits (`--combine`) or have a model tidy each section
  (`--ai`), and a changelog is always committed on its own — see
  [Version bump and changelog](https://github.com/masgeek/commitsmith/blob/main/docs/releases.md#version-bump---bump-and-changelog---changelog)
- **Breaking-change filters** — choose which file types and folders are analyzed for breaking
  changes (`commitsmith init breaking`)
- **Branch and tag protection** — `commitsmith rulesets` applies, lists and deletes GitHub
  rulesets and suggests the workflows a repo lacks (see
  [Branch and tag protection](https://github.com/masgeek/commitsmith/blob/main/docs/rulesets.md#branch-and-tag-protection-commitsmith-rulesets))
- Streaming generation with live progress, and automatic fallback across
  `COMMITSMITH_FALLBACK_MODELS` if the primary model fails or times out
- Pre-flight checks (git repo detection, provider reachability)
- Request timeout handling — no hangs on a stuck call

---

## Requirements

- Node.js **^22.18.0 || >=24.0.0** (see `engines` in `package.json`; uses native `fetch`)
- Git
- One of:
  - [Ollama](https://ollama.com) running locally with a pulled model (default provider):
    ```bash
    ollama pull qwen2.5-coder:7b
    ```
  - An [Ollama Cloud](https://ollama.com), [OpenAI](https://platform.openai.com),
    [Anthropic](https://console.anthropic.com), [Groq](https://console.groq.com), OpenRouter, Gemini,
    Mistral or DeepSeek API key — see [Providers](https://github.com/masgeek/commitsmith/blob/main/docs/providers-and-config.md#providers)

## Installation

### Global (use it in every repository)

```bash
npm install -g @masgeek/commitsmith      # npm
pnpm add -g @masgeek/commitsmith         # pnpm
yarn global add @masgeek/commitsmith     # yarn (classic)
```

### Local (one project only)

```bash
npm install --save-dev @masgeek/commitsmith     # npm
pnpm add -D @masgeek/commitsmith                # pnpm
yarn add -D @masgeek/commitsmith                # yarn

npx commitsmith --help                          # run it (pnpm: pnpm exec commitsmith)
```

Add a script so the team can run it the same way: `"commit": "commitsmith"` in `package.json`.

### Without installing

```bash
npx @masgeek/commitsmith --help
pnpm dlx @masgeek/commitsmith --help
```

### From a clone or from GitHub

```bash
pnpm add -g file:.                              # from a local clone, run inside it
npm install -g github:masgeek/commitsmith       # straight from GitHub
```

Then run `commitsmith init` to pick a provider and model. The binary is also installed as `csmith`
and `csm`. Uninstall with `npm rm -g @masgeek/commitsmith` or `pnpm remove -g @masgeek/commitsmith`.
More options (git alias, per-project script) are in the
[installation guide](https://github.com/masgeek/commitsmith/blob/main/docs/installation.md).

---

## Usage

```bash
commitsmith init                    # interactive setup — choose a provider/model, write a config file

git add <files>

commitsmith                        # print a message for all staged changes (no commit)
commitsmith --commit                # generate, confirm, then commit
commitsmith -y                      # generate and commit, no confirmation

commitsmith --split                 # auto-detect related files, merge them; one message per file otherwise
commitsmith --split --commit        # same, confirm and commit each resulting commit
commitsmith --split -y              # same, no confirmation prompts
commitsmith --split --no-group-detection -y  # strict one commit per staged file, no relatedness detection

commitsmith --split-hunks --commit  # one commit per logical diff hunk
commitsmith --split-hunks -y        # same, no confirmation prompts

commitsmith --group --commit        # cluster related staged files, one commit per group (no per-file fallback)
commitsmith --group -y              # same, no confirmation prompts

commitsmith --split-hunks --dry-run # preview hunks + messages, no staging or commits
commitsmith --check                 # re-classify HEAD's diff, warn if its message looks inconsistent
commitsmith --check --from v1.0.0   # scan every commit since a ref (pre-release gate for unflagged breaking changes)

commitsmith --release-notes         # print user-facing notes since the last tag, compared against HEAD
commitsmith --release-notes --from v1.0.0   # use a specific base ref instead of the last tag
commitsmith --release-notes --branch main   # compare the base ref against a branch instead of HEAD
commitsmith --release-notes --store play --lang fr,sw --output notes.md   # 500-char limit, extra languages, save to a file

commitsmith --no-interactive        # never prompt (automatic when piped or CI is set); --interactive forces prompts on a TTY

commitsmith --no-breaking-detection # skip breaking-change classification
commitsmith --help                  # short overview: one line per command
commitsmith help <command>          # full page for one command, e.g. commitsmith help pr
commitsmith <command> --help        # same: commitsmith init github --help, commitsmith --review --help
```

At any confirmation prompt (`[y/N/e]`), answer `e` to open the generated message
in `$GIT_EDITOR`/`$EDITOR` (falls back to `notepad`/`vi`) before committing.

### Which mode should I use?

| Mode                           | Granularity                                                                                   | Use when                                                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| default                        | one commit for everything staged                                                              | quick, single logical change across files                                                                                                                                                              |
| `--split`                      | merges related files into one commit each, one commit per file for everything else            | several files staged together, some of which belong to the same feature/fix and some don't (e.g. a migration + model + seeder for one feature, plus an unrelated typo fix elsewhere) — the common case |
| `--split --no-group-detection` | strict one commit per file                                                                    | you specifically want no relatedness detection, e.g. for a quick skim-and-commit workflow                                                                                                              |
| `--split-hunks`                | one commit per diff hunk                                                                      | one file with several distinct, unrelated edits (e.g. multiple refactors in one seeder/class)                                                                                                          |
| `--group`                      | one commit per detected group of related files, no per-file fallback for a single staged file | same relatedness detection as `--split`, when you want to be explicit about expecting groups                                                                                                           |
| `--check`                      | read-only — classifies HEAD's existing diff                                                   | verifying (by hand, in CI, or in a hook) that someone's handwritten commit message didn't miss a breaking-change flag or use the wrong type                                                            |
| `--release-notes`              | read-only — summarizes the diff from a tag/base to HEAD or `--branch <ref>`                   | writing user-facing release notes for an app store listing or a release announcement                                                                                                                   |

---

## Documentation

| Guide                                                                                                                  | What is in it                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [Installation](https://github.com/masgeek/commitsmith/blob/main/docs/installation.md)                                  | Ways to install commitsmith.                                                                                     |
| [Providers and configuration](https://github.com/masgeek/commitsmith/blob/main/docs/providers-and-config.md)           | Choosing a model provider, `commitsmith init`, and every config option.                                          |
| [Generating commits](https://github.com/masgeek/commitsmith/blob/main/docs/commits.md)                                 | Message format, split / group / hunk modes, dry runs and interactive prompts.                                    |
| [Checking, reviewing and fixing commits](https://github.com/masgeek/commitsmith/blob/main/docs/checking-and-review.md) | `--check`, commit rules, `--review`, `--breaking`, the secret guard, hooks, `--amend`, `--fixup` and `--reword`. |
| [Versions, changelog and releases](https://github.com/masgeek/commitsmith/blob/main/docs/releases.md)                  | `--bump`, `--changelog`, `--release`, `--release-tags`, release notes and the CI lint action.                    |
| [Pull requests and stand-ups](https://github.com/masgeek/commitsmith/blob/main/docs/git-workflow.md)                   | `--pr` and `--standup`.                                                                                          |
| [Branch and tag protection](https://github.com/masgeek/commitsmith/blob/main/docs/rulesets.md)                         | `commitsmith rulesets`: GitHub rulesets, workflows and the local UI.                                             |
| [Development notes](https://github.com/masgeek/commitsmith/blob/main/docs/development.md)                              | Project structure, how this repository releases itself, and design choices.                                      |
| [Troubleshooting](https://github.com/masgeek/commitsmith/blob/main/docs/troubleshooting.md)                            | Common problems and fixes.                                                                                       |
| [CI](https://github.com/masgeek/commitsmith/blob/main/docs/ci.md)                                                      | Workflows and the reusable GitHub Actions.                                                                       |

---

## License

MIT — see [`LICENSE`](./LICENSE).
