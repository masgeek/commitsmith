# Providers and configuration

Choosing a model provider, `commitsmith init`, and every config option. Back to the [README](../README.md).

## Providers

Set via `COMMITSMITH_PROVIDER` (env var or `provider` in a config file — see
[Configuration](#configuration)). Default: `ollama`.

| Provider                                   | `COMMITSMITH_PROVIDER` | API key required                                                | Default host                                              |
| ------------------------------------------ | ---------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| Local Ollama                               | `ollama`               | no                                                              | `http://localhost:11434`                                  |
| Ollama Cloud                               | `ollama-cloud`         | [yes](https://ollama.com/settings/keys) (`COMMITSMITH_API_KEY`) | `https://ollama.com`                                      |
| OpenAI (or any OpenAI-compatible endpoint) | `openai`               | [yes](https://platform.openai.com/api-keys)                     | `https://api.openai.com/v1`                               |
| Anthropic                                  | `anthropic`            | [yes](https://console.anthropic.com/settings/keys)              | `https://api.anthropic.com`                               |
| Groq                                       | `groq`                 | [yes](https://console.groq.com/keys)                            | `https://api.groq.com/openai/v1`                          |
| OpenRouter                                 | `openrouter`           | [yes](https://openrouter.ai/settings/keys)                      | `https://openrouter.ai/api/v1`                            |
| Google Gemini                              | `gemini`               | [yes](https://aistudio.google.com/apikey)                       | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Mistral                                    | `mistral`              | [yes](https://console.mistral.ai/api-keys)                      | `https://api.mistral.ai/v1`                               |
| DeepSeek                                   | `deepseek`             | [yes](https://platform.deepseek.com/api_keys)                   | `https://api.deepseek.com`                                |

```bash
# Local Ollama (default) — nothing to set
commitsmith

# Ollama Cloud — https://ollama.com/settings/keys
COMMITSMITH_PROVIDER=ollama-cloud COMMITSMITH_API_KEY=... COMMITSMITH_MODEL=qwen3-coder:480b-cloud commitsmith

# OpenAI
COMMITSMITH_PROVIDER=openai COMMITSMITH_API_KEY=sk-... COMMITSMITH_MODEL=gpt-4o-mini commitsmith

# Anthropic
COMMITSMITH_PROVIDER=anthropic COMMITSMITH_API_KEY=sk-ant-... COMMITSMITH_MODEL=claude-haiku-5-5 commitsmith

# Groq — https://console.groq.com/keys (default model llama-3.3-70b-versatile)
COMMITSMITH_PROVIDER=groq COMMITSMITH_API_KEY=gsk_... commitsmith

# OpenRouter (model ids like openai/gpt-4o-mini), Gemini, Mistral, DeepSeek — same shape:
COMMITSMITH_PROVIDER=openrouter COMMITSMITH_API_KEY=sk-or-... COMMITSMITH_MODEL=anthropic/claude-3.5-haiku commitsmith
COMMITSMITH_PROVIDER=gemini COMMITSMITH_API_KEY=... commitsmith      # gemini-2.5-flash
COMMITSMITH_PROVIDER=mistral COMMITSMITH_API_KEY=... commitsmith     # mistral-small-latest
COMMITSMITH_PROVIDER=deepseek COMMITSMITH_API_KEY=... commitsmith    # deepseek-chat

# Any other OpenAI-compatible endpoint (Together, OpenRouter, a self-hosted
# vLLM/LM Studio server, etc.) — point COMMITSMITH_PROVIDER=openai at it:
COMMITSMITH_PROVIDER=openai COMMITSMITH_HOST=https://api.together.xyz/v1 COMMITSMITH_API_KEY=... COMMITSMITH_MODEL=<model> commitsmith
```

`--split`/`--group` relatedness detection, `--check`, and `--release-notes` use
the same provider and model as everything else — no separate configuration needed.

## Configuration

Environment variables take precedence over a config file, which takes
precedence over built-in defaults.

### `commitsmith init`

The fastest way to set up a project: an interactive wizard that asks for a
provider, host, and (for cloud providers) an API key, then **fetches that
provider's actual available models live** and lets you pick one from a list
instead of guessing a name — falling back to free-text entry if the fetch
fails (e.g. Ollama isn't running, or the key is wrong). Also asks for a
breaking-change preference, optional fallback models, and **where to save**:

- **This project only** (`./.commitsmithrc.json`) — never stores an API key;
  meant to be committed and shared with your team.
- **Your user profile (global)** — writes to the OS-standard per-user config
  directory (see [Config file](#config-file)), used as a fallback by any
  project that has no config of its own. Here you can optionally also store
  the API key itself, since this file is private to you — asked explicitly,
  off by default.

```bash
commitsmith init
```

Safe to run before Ollama is reachable, outside a git repo, and right after
installing. It asks where to save first, then offers what is already configured there as the
default for every question (provider, host, model, breaking detection, fallback models, and a
saved API key it can reuse). Re-running it updates only those provider settings and keeps every
other key (commit rules, GitHub App, breaking filters, ...); it asks before touching an existing
file and never replaces one that is not valid JSON.

| Variable                              | Default                          | Description                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMMITSMITH_PROVIDER`                | `ollama`                         | `ollama` \| `ollama-cloud` \| `openai` \| `anthropic` \| `groq` \| `openrouter` \| `gemini` \| `mistral` \| `deepseek` — see [Providers](#providers)                                                                                                                                          |
| `COMMITSMITH_API_KEY`                 | _(none)_                         | required for every provider except local `ollama`                                                                                                                                                                                                                                             |
| `COMMITSMITH_MODEL`                   | provider-dependent               | model to use (see [Providers](#providers) for each provider's default)                                                                                                                                                                                                                        |
| `COMMITSMITH_HOST`                    | provider's standard API base URL | override to point `openai` at a compatible endpoint, or any provider at a proxy                                                                                                                                                                                                               |
| `COMMITSMITH_MAX_DIFF`                | `6000`                           | Max characters of diff sent per request (larger diffs are truncated)                                                                                                                                                                                                                          |
| `COMMITSMITH_MAX_TOKENS`              | `4096`                           | Output-token cap sent to OpenAI-compatible providers (config key `maxTokens`; `commitsmith init` asks for it). Without a cap, OpenRouter reserves the model's maximum per request and fails on a small credit balance. Reasoning models spend part of it thinking, so keep it at 2000 or more |
| `COMMITSMITH_TIMEOUT_MS`              | `60000`                          | Per-request inactivity timeout, in milliseconds (resets on every streamed chunk)                                                                                                                                                                                                              |
| `COMMITSMITH_GROUP_MAX_DIFF_PER_FILE` | `1200`                           | Max characters of _each file's_ diff sent during `--split`/`--group` relatedness detection (all staged files are sent together in one request)                                                                                                                                                |
| `COMMITSMITH_RELEASE_NOTES_CONTEXT`   | _(none)_                         | short product description injected into the `--release-notes` prompt (config key `releaseNotesContext`)                                                                                                                                                                                       |
| `COMMITSMITH_FALLBACK_MODELS`         | _(none)_                         | comma-separated models to try, in order, on the same provider, if the primary model fails or times out                                                                                                                                                                                        |

### Config file

Looked up via [cosmiconfig](https://github.com/cosmiconfig/cosmiconfig) under
the name `commitsmith`, with `searchStrategy: 'global'` — meaning it checks, in order:

1. `.commitsmithrc`, `.commitsmithrc.json`, `.commitsmithrc.yaml`, `.commitsmithrc.js`,
   `commitsmith.config.js`, or an `"commitsmith"` key in `package.json`, in the
   current directory and every parent directory up to your home directory
   (a **project config** — the first one found wins)
2. If none of those exist, the OS-standard per-user config directory as a
   **global fallback** — `%APPDATA%\commitsmith\Config` on Windows,
   `~/Library/Preferences/commitsmith` on macOS, `~/.config/commitsmith` on Linux
   (checking `config.json`, `config.yaml`, `config.js`, etc. there)

`commitsmith init` can write to either location — run it and pick "This project
only" or "Your user profile (global)".

```json
{
  "commitsmith": {
    "provider": "ollama",
    "model": "qwen2.5-coder:7b",
    "maxDiff": 6000,
    "timeoutMs": 60000,
    "maxTokens": 4096,
    "groupMaxDiffPerFile": 1200,
    "fallbackModels": ["qwen2.5-coder:1.5b"],
    "breakingDetection": true,
    "breakingInclude": [],
    "breakingExclude": [".github/**"],
    "breakingContext": "",
    "styleExamples": 8,
    "inferScope": true,
    "diffWarnings": true
  }
}
```

(The `"commitsmith"` wrapper key is only for `package.json`; a standalone
`.commitsmithrc.json` or the global `config.json` holds those fields directly,
with no wrapper — that's what `commitsmith init` writes.)

Keys mirror the env vars above (camelCase, without the `COMMITSMITH_` prefix).

**Secrets**: a **project** config should never contain an `apiKey` — it's
meant to be shared/committed, and `commitsmith init` never offers to put one
there. For the **global** config, `init` offers three ways to handle a
cloud provider's API key, in order of preference:

1. **OS keychain (recommended)** — Windows Credential Manager, macOS
   Keychain, or Linux Secret Service, via [`@napi-rs/keyring`](https://github.com/napi-rs/node-rs).
   Nothing is written to any file; `commitsmith` looks it up by provider name
   at startup. Falls back to plain text automatically if the OS has no
   reachable keychain backend (e.g. headless Linux/CI without a Secret
   Service daemon running).
2. **Plain text in the global config file** — simplest, but readable by
   anything with file access. The file is restricted to owner-only
   read/write where the OS supports it (not meaningfully enforced on
   Windows, so keep it private yourself there).
3. **Don't save it** — set `COMMITSMITH_API_KEY` yourself instead.

Resolution order at runtime is env var → config file's plaintext `apiKey` →
OS keychain. `COMMITSMITH_API_KEY` always wins when set, regardless of what's
stored elsewhere.

Set env vars persistently on Windows (per-user):

```powershell
[System.Environment]::SetEnvironmentVariable('COMMITSMITH_MODEL', 'qwen2.5-coder:7b', 'User')
```

(requires a fresh terminal to take effect)
