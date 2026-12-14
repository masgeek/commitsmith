# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

_No notable changes._

## [4.2.1] - 2026-12-14

### 🐛 Bug fixes

- **ci:** let the release workflow tag from develop again (10eb099)

## [4.2.0] - 2026-12-14

### ✨ Features

- **init:** preselect the values already configured (2420a26)
- **providers:** add OpenRouter, Gemini, Mistral and DeepSeek (2afcdfb)
- **providers:** add Groq as a first-class provider (5aaa4c3)
- **commit:** always commit the changelog on its own (fe0b972)

### 🐛 Bug fixes

- **init:** merge into an existing config instead of overwriting it (a85f711)

## [4.1.0] - 2026-12-11

### ✨ Features

- **rulesets:** let the model evaluate the codebase and determine workflows (a3b4624)
- **rulesets:** track every branch of a repo during sync (43a9abf)
- **rulesets:** choose branches and create the suggested workflows by pull request (5c59a14)
- **config:** prefer the GitHub bot whenever credentials are configured (843f3b7)
- **rulesets:** suggest workflows after evaluating a repo (f0edbb5)
- **rulesets:** load existing rulesets that are not ours (40bad32)
- **rulesets:** delete rulesets and name profiles automatically (df7a0c0)
- **rulesets:** ship rulesets as a built-in command with GitHub App auth, AI check suggestions and a local web UI (bf880cf)
- **scripts:** add interactive ruleset generator with repo sync, bulk apply and local web UI (4e07d72)

### 🐛 Bug fixes

- **rulesets:** address PR review feedback (0124dcd)

### 📝 Documentation

- **agents:** list the rulesets pnpm scripts including rulesets:dev (51698a5)

### Other changes

- Update pnpm to v12.29.0 (95c05b3)
- Update dependency prettier to v3.10.2 (0beee22)

## [4.0.0] - 2026-12-03

### ⚠️ BREAKING CHANGES

- update src/help.mjs — existing scripts using these flags will no longer work; existing scripts using these flags will no longer work
- **cli:** Refactor CLI argument handling and validation — existing .commitsmithrc files stop applying maxDiff; existing scripts relying on these flags will no longer work; existing scripts relying on these flag groups will no longer work
- **modes:** add support for breaking change detection — existing users relying on the default behavior of `applyFilter` will now have it set to `false`
- **modes:** add guided setup for breaking change detection — This introduces a new public interface that existing users/callers may not be aware of.
- **modes:** add support for breaking change detection — Existing users relying on the current signature of these functions will break; Existing users not using these new functions will not be affected; Existing users relying on the previous behavior of `classify` will break
- **modes:** add support for breaking change detection — existing users relying on the default behavior will now need to explicitly set `applyFilter` to `true` to maintain the previous behavior.; existing users may need to update their code to handle the new parameter.; existing users may need to update their code to use the new function.
- **help:** update help for breaking change detection — Existing users relying on the old command structure may need to update their scripts or configurations.; Existing users may need to update their documentation or scripts to reflect the new setup command.
- **generate:** add support for breaking change detection — existing .commitsmithrc files stop applying BREAKING_FILES; existing .commitsmithrc files stop applying BREAKING_FILES; existing .commitsmithrc files stop applying BREAKING_FILES
- **config:** add support for breaking change detection — Existing users relying on the default behavior or environment variables for breaking-change detection will need to update their configurations.
- **cli:** add support for breaking change mode — existing users relying on the `init` command will need to update their scripts to use `init-breaking`
- **cli:** add support for breaking change mode — existing scripts using `init github` will now also trigger `initBreakingMode`; existing code that relies on `args.includes('--name')` will need to be updated to use `flagValues`; existing scripts using these flags will need to be updated to handle the new behavior

### ✨ Features

- **cli:** Add new flag validation module (6328321)
- **scripts:** Add new script for formatting staged files (a8e1691)
- **modes:** add guided setup for breaking change detection (76c27a4)
- **exclude:** add support for breaking change detection (f48b313)

### 🐛 Bug fixes

- **git:** parse diff header paths without splitting at a ' b/' in the name (66bc1d1)
- **breaking:** address PR review follow-ups for file filtering (8278d35)
- **git:** read file names with -z so quoted paths match (aec0051)
- **breaking:** address PR review feedback (5b6c695)

### ♻️ Refactoring

- **cli:** Refactor CLI argument handling and validation (396a86f)
- **readme:** update CI workflow commands in README (177f89a)
- **rules:** add support for breaking change detection (a234906)
- **modes:** add support for breaking change detection (e53792d)
- **modes:** add support for breaking change detection (3943ee6)
- **modes:** add support for breaking change detection (cf52ecf)
- **generate:** add support for breaking change detection (6811ee9)
- **config:** add support for breaking change detection (f81cf70)
- **cli:** add support for breaking change mode (b374752)
- **cli:** add support for breaking change mode (867b109)

### 📝 Documentation

- **AGENTS.md:** Refactor AGENTS.md for clarity and conciseness (ea61f29)
- **help:** update help for breaking change detection (14b2da4)
- update documentation for breaking change detection (56944f7)

### Other changes

- Update pnpm to v12.26.0 (8cf12c9)

## [3.0.0] - 2026-11-28

### ⚠️ BREAKING CHANGES

- Merge pull request #33 from masgeek/bot/github (#34) — Any external callers or tests relying on insertChangelogSection will break due to the function being missing.

### ✨ Features

- **release:** add support for gitmoji and extended release rules in bump-version workflow (cde4abd)
- **release:** implement automated tag pushing and GitHub Release creation (0a929f6)
- **workflow:** add release, fixup, reword, standup and CI commit lint (2265129)

### 📝 Documentation

- **ci:** introduce comprehensive CI documentation (f48b4ea)

### Other changes

- Merge pull request #33 from masgeek/bot/github (#34) (a7225ae)

## [2.0.1] - 2026-11-26

### ⚠️ BREAKING CHANGES

- **changelog:** enhance changelog generation and version tag handling — Any external callers or tests relying on insertChangelogSection will break due to the function being missing.

### ✨ Features

- **changelog:** enhance changelog generation and version tag handling (40cdcbb)
- **cli:** implement a comprehensive help system (c8e26a1)
- **git:** implement git hook management (f1a14b9)
- **cli:** add amend, review, and doctor utility modes (29cbe22)
- **release:** add version bumping and changelog generation (deac572)
- **tickets:** add automatic ticket reference extraction (d46da9f)
- **conventional:** implement configurable commit rules and linting (6647d70)
- **github:** add support for opening pull requests as a GitHub App bot (c8fbaca)

### 🔒 Security

- **secrets:** add offline secret scanning and prompt guarding (2553665)

### ♻️ Refactoring

- **breaking:** generalize breaking change input preparation (36ad2c5)

### 📝 Documentation

- update agent guidelines regarding offline modes (c07b7a1)
- initialize project changelog (579f71b)

## [1.0.4] - 2026-11-26

### ✨ Features

- **cli:** add --pr mode to generate and create GitHub pull requests (3293ef5)
- **cli:** extend --check to support commit range scanning (71389e8)
- **cli:** add --breaking mode for focused breaking change detection (7824062)

### ♻️ Refactoring

- **breaking-detection:** improve breaking change footer formatting and detection flow (54f7c8c)

## [1.0.3] - 2026-11-26

### ✨ Features

- **cli:** add csmith and csm short command aliases (0045174)

## [1.0.0] - 2026-11-26

### ✨ Features

- initial commit (a190fc2)
