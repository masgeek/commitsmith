# Troubleshooting

Common problems and fixes. Back to the [README](../README.md).

## Troubleshooting

**"Cannot reach Ollama at http://localhost:11434"**
Ollama isn't running. Start it with `ollama serve`, or set `COMMITSMITH_HOST`
if it's running elsewhere, or `COMMITSMITH_PROVIDER=openai`/`anthropic`/`ollama-cloud`
to use a cloud provider instead.

**"COMMITSMITH_API_KEY ... is required for provider ..."**
Set `COMMITSMITH_API_KEY` for any provider other than local `ollama` (OpenAI,
Anthropic, and Ollama Cloud all require one).

**401 Unauthorized despite having configured a key via `commitsmith init`**
Check whether `COMMITSMITH_API_KEY` is already set in your shell — the env var
always takes precedence over a key stored in the OS keychain or a config
file, so a stale/leftover value there silently overrides anything you just
configured. `echo $COMMITSMITH_API_KEY` (bash/zsh) or `echo $env:COMMITSMITH_API_KEY`
(PowerShell) to check, and unset it if it's not what you meant to use.

**Message still splits into multiple commits for one file**
Use `--split-hunks` instead of the default mode — it separates by logical
diff hunk rather than relying on the model to compress everything into one
message.

**Request timed out**
Increase `COMMITSMITH_TIMEOUT_MS`, reduce `COMMITSMITH_MAX_DIFF`, switch to a
smaller/faster model via `COMMITSMITH_MODEL`, or set `COMMITSMITH_FALLBACK_MODELS`
to retry with a backup model automatically.

**`git commit failed`**
Usually a pre-commit hook or lint-staged failure unrelated to `commitsmith` —
check the git output printed above the error; it's passed through via
`stdio: 'inherit'`.

**"No release-notes base ref found"**
The working repo has no git tags yet. Give `--release-notes` an explicit base,
e.g. `--from v1.0.0` or `--from HEAD~10`.

**"No changes between ... and ..."**
The two refs have no commits or diff between them (pick an older `--from` base
or a different `--branch`).

**"--from: ... is not a valid ref"**
The ref doesn't exist in this repo (typo, or the tag wasn't fetched: `git fetch --tags`).
