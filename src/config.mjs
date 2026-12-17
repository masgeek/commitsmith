import fs from 'node:fs';
import { cosmiconfig } from 'cosmiconfig';
import { GLOBAL_CONFIG_PATH } from './global-config.mjs';
import { normalizeRules } from './rules.mjs';
import { die } from './die.mjs';
import { normalizeList, DEFAULT_BREAKING_EXCLUDE } from './exclude.mjs';
import { breakingIncludeFlags, breakingExcludeFlags } from './cli-args.mjs';
import { getApiKeySecret } from './secrets.mjs';

/** Parsed JSON object from a file, or {} when it is missing, unreadable, or not an object. */
export function readJsonObject(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function parseModelList(value) {
  if (!value) return [];
  const items = Array.isArray(value) ? value : String(value).split(',');
  return items.map((m) => String(m).trim()).filter(Boolean);
}

/** Providers that speak the OpenAI chat-completions protocol (same client, own host and default model). */
export const OPENAI_COMPATIBLE = new Set(['openai', 'groq', 'openrouter', 'gemini', 'mistral', 'deepseek']);

export const ALLOWED_PROVIDERS = new Set(['ollama', 'ollama-cloud', 'anthropic', ...OPENAI_COMPATIBLE]);

export const DEFAULT_HOSTS = {
  ollama: 'http://localhost:11434',
  'ollama-cloud': 'https://ollama.com',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  mistral: 'https://api.mistral.ai/v1',
  deepseek: 'https://api.deepseek.com',
};

export const DEFAULT_MODELS = {
  ollama: 'qwen2.5-coder:7b',
  'ollama-cloud': 'qwen3-coder:480b-cloud',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-5-5',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'openai/gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  mistral: 'mistral-small-latest',
  deepseek: 'deepseek-chat',
};

let cached;

/**
 * Lazily resolves and memoizes the full config: a cosmiconfig file search
 * plus, for non-ollama providers, an OS-keychain lookup. Deliberately not
 * done at module-evaluation time — that made every importer of this module
 * (directly or transitively) pay for a filesystem search and a
 * permission-prompting keychain read just by being imported, which made
 * unrelated pure functions untestable in isolation. Every caller gets the
 * same cached object after the first resolution in the process.
 *
 * searchStrategy: 'global' makes the search walk up from cwd to the user's
 * home directory (checking .commitsmithrc/.json/.yaml/.js and package.json's
 * "commitsmith" key at every level — not just cwd, which is cosmiconfig's
 * default 'none' strategy), then also check the OS-standard global config
 * directory (e.g. %APPDATA%\commitsmith\Config on Windows, ~/.config/commitsmith
 * on Linux) as a final fallback. This is what makes a project-less global
 * config (written by `commitsmith init`) actually get picked up.
 */
export async function loadConfig() {
  if (cached) return cached;

  const configResult = await cosmiconfig('commitsmith', { searchStrategy: 'global' }).search();
  const fileConfig = configResult?.config ?? {};
  const fileConfigPath = configResult?.filepath ?? null;

  const PROVIDER = (process.env.COMMITSMITH_PROVIDER || fileConfig.provider || 'ollama').toLowerCase();
  if (!ALLOWED_PROVIDERS.has(PROVIDER)) {
    die(`Unknown COMMITSMITH_PROVIDER "${PROVIDER}". Supported: ${[...ALLOWED_PROVIDERS].join(', ')}.`);
  }

  // Precedence: env var > plaintext in a config file > OS keychain. Skipped
  // entirely for local ollama, which never needs a key — avoids an
  // unnecessary (and on macOS, permission-prompting) keychain lookup.
  const API_KEY =
    process.env.COMMITSMITH_API_KEY ||
    fileConfig.apiKey ||
    (PROVIDER !== 'ollama' ? (await getApiKeySecret(PROVIDER)) || '' : '');
  const MODEL = process.env.COMMITSMITH_MODEL || fileConfig.model || DEFAULT_MODELS[PROVIDER];
  const HOST = process.env.COMMITSMITH_HOST || fileConfig.host || DEFAULT_HOSTS[PROVIDER];
  const MAX_DIFF = Number(process.env.COMMITSMITH_MAX_DIFF || fileConfig.maxDiff || 6000);
  // Output cap for OpenAI-compatible providers. Without one, OpenRouter and others reserve the model's maximum
  // (e.g. 65536 tokens) per request, which fails on a small credit balance. Replies here are small JSON objects, but
  // reasoning models spend part of the cap thinking, so the default leaves room.
  const maxTokensNum = Number(process.env.COMMITSMITH_MAX_TOKENS || fileConfig.maxTokens);
  const MAX_TOKENS = Number.isInteger(maxTokensNum) && maxTokensNum >= 256 ? maxTokensNum : 4096;
  const TIMEOUT_MS = Number(process.env.COMMITSMITH_TIMEOUT_MS || fileConfig.timeoutMs || 60000);
  const GROUP_MAX_DIFF_PER_FILE = Number(
    process.env.COMMITSMITH_GROUP_MAX_DIFF_PER_FILE || fileConfig.groupMaxDiffPerFile || 1200
  );
  const FALLBACK_MODELS = parseModelList(process.env.COMMITSMITH_FALLBACK_MODELS || fileConfig.fallbackModels);

  const RELEASE_NOTES_CONTEXT = String(
    process.env.COMMITSMITH_RELEASE_NOTES_CONTEXT || fileConfig.releaseNotesContext || ''
  ).trim();

  // Commit rules (allowed scopes/types, max subject length, gitmoji on/off) and ticket links from branch names.
  // Like the GitHub App keys below, they fall back to the global config file when a project config exists.
  const globalFile = readJsonObject(GLOBAL_CONFIG_PATH);
  const { rules: RULES, warnings: RULE_WARNINGS } = normalizeRules(fileConfig.commitRules ?? globalFile.commitRules);
  const footerRaw = String(
    process.env.COMMITSMITH_TICKET_FOOTER || fileConfig.ticketFooter || globalFile.ticketFooter || 'Refs'
  );
  const TICKETS = {
    enabled: (fileConfig.ticketLinks ?? globalFile.ticketLinks) !== false,
    pattern: String(fileConfig.ticketPattern ?? globalFile.ticketPattern ?? ''),
    footer: /^[A-Za-z][A-Za-z-]*$/.test(footerRaw) ? footerRaw : 'Refs',
  };

  // What to do with likely secrets found in text about to be sent to a model: redact (default), block, or off.
  const guardRaw = String(process.env.COMMITSMITH_SECRET_GUARD || fileConfig.secretGuard || 'redact').toLowerCase();
  const SECRET_GUARD = ['redact', 'block', 'off'].includes(guardRaw) ? guardRaw : 'redact';

  // "Open PRs as a bot": a bot token, or a GitHub App (id + private key file + optional installation id).
  // The private key itself is never stored here — only the path to the .pem.
  // cosmiconfig returns only the FIRST config file it finds, so a project
  // .commitsmithrc.json would hide the machine-specific key path that
  // `init github` keeps in the global config. Fall back to the global file for
  // these keys: env var > the found config file > the global config file.
  const pick = (key) => fileConfig[key] ?? globalFile[key];
  // Prompt/UX niceties. styleExamples = how many recent commit subjects to show the model (0 = off).
  const styleRaw = process.env.COMMITSMITH_STYLE_EXAMPLES ?? pick('styleExamples');
  const styleNum = styleRaw === undefined || styleRaw === '' || styleRaw === null ? NaN : Number(styleRaw);
  const STYLE_EXAMPLES = Number.isInteger(styleNum) && styleNum >= 0 && styleNum <= 30 ? styleNum : 8;
  const INFER_SCOPE = pick('inferScope') !== false;
  const DIFF_WARNINGS = pick('diffWarnings') !== false;
  // Which files breaking-change detection looks at. include (extensions/globs; empty = all files) then exclude
  // (default .github/**). Precedence: --breaking-* flags > env var > config file > default.
  const listFrom = (flags, env, key, fallback) =>
    flags.length > 0 ? flags : (normalizeList(process.env[env]) ?? normalizeList(pick(key)) ?? fallback);
  const BREAKING_FILES = {
    include: listFrom(breakingIncludeFlags, 'COMMITSMITH_BREAKING_INCLUDE', 'breakingInclude', []),
    exclude: listFrom(breakingExcludeFlags, 'COMMITSMITH_BREAKING_EXCLUDE', 'breakingExclude', [
      ...DEFAULT_BREAKING_EXCLUDE,
    ]),
  };

  // One or two sentences saying what this project's public interface is (e.g. "a CLI: only flags, config keys and
  // output formats are public; exports under src/ are internal"). Steers every breaking-change judgment.
  const BREAKING_CONTEXT = String(process.env.COMMITSMITH_BREAKING_CONTEXT || pick('breakingContext') || '').trim();

  const GITHUB_BOT = {
    asDefault: false,
    token: process.env.COMMITSMITH_GH_TOKEN || '',
    appId: process.env.COMMITSMITH_GH_APP_ID || pick('githubAppId') || '',
    keyPath: process.env.COMMITSMITH_GH_APP_KEY_PATH || pick('githubAppKeyPath') || '',
    installationId: process.env.COMMITSMITH_GH_APP_INSTALLATION_ID || pick('githubAppInstallationId') || '',
  };
  // The bot is preferred whenever one is configured (a token, or an App id + key), so PRs and releases come from it
  // and can trigger workflows; prAsBot / COMMITSMITH_PR_AS_BOT set to false (0, no) opts out, true forces it.
  const botSetting = String(process.env.COMMITSMITH_PR_AS_BOT ?? pick('prAsBot') ?? '').trim();
  GITHUB_BOT.asDefault =
    /^(1|true|yes)$/i.test(botSetting) ||
    (botSetting === '' && Boolean(GITHUB_BOT.token || (GITHUB_BOT.appId && GITHUB_BOT.keyPath)));

  cached = {
    fileConfig,
    fileConfigPath,
    PROVIDER,
    API_KEY,
    MODEL,
    HOST,
    MAX_DIFF,
    TIMEOUT_MS,
    MAX_TOKENS,
    GROUP_MAX_DIFF_PER_FILE,
    FALLBACK_MODELS,
    RELEASE_NOTES_CONTEXT,
    BREAKING_CONTEXT,
    GITHUB_BOT,
    SECRET_GUARD,
    RULES,
    RULE_WARNINGS,
    TICKETS,
    STYLE_EXAMPLES,
    INFER_SCOPE,
    DIFF_WARNINGS,
    BREAKING_FILES,
  };
  return cached;
}
