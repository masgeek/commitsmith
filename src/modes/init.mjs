import fs from 'node:fs';
import path from 'node:path';
import * as clack from '@clack/prompts';
import { DEFAULT_HOSTS, DEFAULT_MODELS, OPENAI_COMPATIBLE, readJsonObject } from '../config.mjs';
import { setApiKeySecret, getApiKeySecret } from '../secrets.mjs';
import { GLOBAL_CONFIG_DIR, GLOBAL_CONFIG_PATH } from '../global-config.mjs';
import { PROVIDER_OPTIONS, API_KEY_URLS } from '../provider-options.mjs';
import { cancelled, promptForModel } from '../wizard-ui.mjs';
import { mergeConfigFile } from './init-github.mjs';

const DEFAULT_MAX_TOKENS = 4096;

/**
 * Interactive setup: asks for provider/model/host/preferences and writes
 * either a project-local .commitsmithrc.json or a global one in the OS-standard
 * per-user config directory (see GLOBAL_CONFIG_PATH) — cosmiconfig's
 * searchStrategy: 'global' (see config.mjs) checks that directory as a
 * fallback for every project that doesn't have its own config. The
 * project-local file never stores an API key, since it's meant to be
 * shared/committed; the global file may, opt-in, since it's private to the
 * user. Safe to run before Ollama is reachable or outside a git repo.
 */
export async function runInitMode() {
  clack.intro('commitsmith init');

  const scope = await clack.select({
    message: 'Where should this be saved?',
    options: [
      { value: 'project', label: 'This project only', hint: `./.commitsmithrc.json — safe to commit/share` },
      {
        value: 'global',
        label: 'Your user profile (global)',
        hint: `${GLOBAL_CONFIG_PATH} — used when a project has no config of its own`,
      },
    ],
    initialValue: 'project',
  });
  if (cancelled(scope)) return;

  const configPath = scope === 'global' ? GLOBAL_CONFIG_PATH : path.join(process.cwd(), '.commitsmithrc.json');
  // What is already configured there is offered as the default for every question below.
  const existing = readJsonObject(configPath);
  if (Object.keys(existing).length > 0) clack.log.info(`Current values from ${configPath} are preselected.`);

  const provider = await clack.select({
    message: 'Which provider do you want to use?',
    options: PROVIDER_OPTIONS,
    initialValue: PROVIDER_OPTIONS.some((o) => o.value === existing.provider) ? existing.provider : 'ollama',
  });
  if (cancelled(provider)) return;
  // Host, model and key only carry over when the provider is the one already configured.
  const same = existing.provider === provider ? existing : {};

  if (provider !== 'ollama' && process.env.COMMITSMITH_API_KEY) {
    clack.log.warn(
      `COMMITSMITH_API_KEY is already set in your environment — it will override whatever key you configure ` +
        `here (env var always wins over the keychain or a config file). If that's not what you want, unset it first.`
    );
  }

  const hostDefault = same.host || DEFAULT_HOSTS[provider];
  const host = await clack.text({ message: 'API host', placeholder: hostDefault, defaultValue: hostDefault });
  if (cancelled(host)) return;

  let apiKey = '';
  let reusedKey = false;
  if (provider !== 'ollama') {
    const saved = same.apiKey || (await getApiKeySecret(provider).catch(() => '')) || '';
    if (saved) {
      const reuse = await clack.confirm({
        message: `Use the ${provider} API key that is already saved?`,
        initialValue: true,
      });
      if (cancelled(reuse)) return;
      if (reuse) {
        apiKey = saved;
        reusedKey = true;
      }
    }
  }
  if (provider !== 'ollama' && !reusedKey) {
    if (API_KEY_URLS[provider]) clack.log.info(`Get a ${provider} API key: ${API_KEY_URLS[provider]}`);
    apiKey = await clack.password({
      message: `API key for ${provider} (used to list models and show you how to set it — never written to disk)`,
      validate: (value) => (!value ? 'An API key is required for this provider.' : undefined),
    });
    if (cancelled(apiKey)) return;
  }

  const model = await promptForModel(
    provider,
    host || DEFAULT_HOSTS[provider],
    apiKey,
    same.model || DEFAULT_MODELS[provider]
  );
  if (cancelled(model)) return;

  const breakingDetection = await clack.confirm({
    message: 'Enable breaking-change detection?',
    initialValue: existing.breakingDetection ?? true,
  });
  if (cancelled(breakingDetection)) return;

  // Output cap: OpenRouter and similar hosts reserve the model's maximum when none is sent, which fails on a small balance.
  let maxTokens = null;
  if (OPENAI_COMPATIBLE.has(provider)) {
    const current = Number.isInteger(existing.maxTokens) ? existing.maxTokens : DEFAULT_MAX_TOKENS;
    const raw = await clack.text({
      message: 'Max output tokens per request (caps cost; reasoning models need room, so keep it at 2000+)',
      placeholder: String(DEFAULT_MAX_TOKENS),
      defaultValue: String(current),
      initialValue: String(current),
      validate: (value) => {
        const n = Number(String(value ?? '').trim() || current);
        return Number.isInteger(n) && n >= 256 ? undefined : 'Enter a whole number of at least 256.';
      },
    });
    if (cancelled(raw)) return;
    const n = Number(String(raw).trim() || current);
    // The default is not written unless a value was already saved, so a later default change still applies.
    if (n !== DEFAULT_MAX_TOKENS || existing.maxTokens !== undefined) maxTokens = n;
  }

  const fallbackRaw = await clack.text({
    message: 'Fallback models to retry with on failure (comma-separated, optional)',
    placeholder: 'leave blank for none',
    defaultValue: Array.isArray(existing.fallbackModels) ? existing.fallbackModels.join(', ') : '',
    initialValue: Array.isArray(existing.fallbackModels) ? existing.fallbackModels.join(', ') : '',
  });
  if (cancelled(fallbackRaw)) return;

  const config = {
    provider,
    model: model || DEFAULT_MODELS[provider],
    host: host || DEFAULT_HOSTS[provider],
    breakingDetection,
  };

  if (maxTokens !== null) config.maxTokens = maxTokens;

  const fallbackModels = fallbackRaw
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  if (fallbackModels.length > 0) config.fallbackModels = fallbackModels;

  let keySaveMode = 'none';
  if (apiKey && !reusedKey && scope === 'global') {
    keySaveMode = await clack.select({
      message: `How should your ${provider} API key be saved?`,
      options: [
        {
          value: 'keychain',
          label: 'OS keychain (recommended)',
          hint: 'Windows Credential Manager / macOS Keychain / Linux Secret Service',
        },
        { value: 'plaintext', label: 'Plain text in the config file', hint: 'readable by anything with file access' },
        { value: 'none', label: "Don't save it", hint: "you'll set COMMITSMITH_API_KEY yourself" },
      ],
      initialValue: 'keychain',
    });
    if (cancelled(keySaveMode)) return;
  }

  if (keySaveMode === 'keychain') {
    try {
      await setApiKeySecret(provider, apiKey);
    } catch (err) {
      clack.log.warn(
        `Could not save to the OS keychain (${err.message}). Falling back to plain text in the config file.`
      );
      keySaveMode = 'plaintext';
    }
  }
  if (keySaveMode === 'plaintext') {
    config.apiKey = apiKey;
  }

  if (scope === 'global') {
    fs.mkdirSync(GLOBAL_CONFIG_DIR, { recursive: true });
  }

  // Never replace the file: only the settings asked about here are updated, every other key
  // (commit rules, GitHub App, breaking filters, ...) stays exactly as it was.
  let kept = [];
  if (fs.existsSync(configPath)) {
    kept = Object.keys(existing).filter((k) => !(k in config));
    const update = await clack.confirm({
      message:
        `${configPath} already exists. Update the provider settings in it?` +
        (kept.length > 0 ? ` (kept as they are: ${kept.join(', ')})` : ''),
      initialValue: true,
    });
    if (cancelled(update)) return;
    if (!update) {
      clack.outro('Setup cancelled — existing config left untouched.');
      return;
    }
  }

  try {
    mergeConfigFile(configPath, config);
  } catch (err) {
    clack.log.error(err.message);
    clack.outro('Nothing was written.');
    return;
  }

  if (keySaveMode === 'plaintext') {
    try {
      fs.chmodSync(configPath, 0o600);
    } catch {
      // best-effort — e.g. no-op on Windows, which doesn't honor POSIX mode bits the same way
    }
  }

  const displayPath = scope === 'global' ? configPath : path.relative(process.cwd(), configPath);
  const notes = [
    scope === 'global'
      ? `Wrote ${displayPath} (global — applies to any project without its own config).`
      : `Wrote ${displayPath} — safe to commit, it contains no secrets.`,
  ];

  if (keySaveMode === 'keychain') {
    notes.push('', `Your ${provider} API key is saved in the OS keychain, not in any file.`);
  } else if (keySaveMode === 'plaintext') {
    notes.push(
      '',
      `Your API key is saved in that file, in plain text. Restricted it to owner-only read/write where the OS` +
        ` supports it${process.platform === 'win32' ? ' (Windows does not enforce this the same way — keep this file private)' : ''}.`
    );
  } else if (apiKey && !reusedKey) {
    notes.push(
      '',
      `Set your API key before running commitsmith (not stored anywhere):`,
      `  PowerShell:  $env:COMMITSMITH_API_KEY = "${apiKey}"`,
      `  bash/zsh:    export COMMITSMITH_API_KEY=${apiKey}`
    );
  }

  clack.note(notes.join('\n'), 'Done');
  clack.outro(
    'Run `commitsmith --help` to see all commands. To open PRs as a GitHub App bot: `commitsmith init github`.'
  );
}
