export const PROVIDER_OPTIONS = [
  { value: 'ollama', label: 'Ollama (local)', hint: 'default, no API key, needs `ollama serve` running' },
  { value: 'ollama-cloud', label: 'Ollama Cloud', hint: 'ollama.com — requires an API key' },
  { value: 'openai', label: 'OpenAI', hint: 'or any OpenAI-compatible endpoint (Together, OpenRouter, ...)' },
  { value: 'groq', label: 'Groq', hint: 'fast hosted models — requires an API key (console.groq.com)' },
  { value: 'openrouter', label: 'OpenRouter', hint: 'one key for many models (openrouter.ai)' },
  { value: 'gemini', label: 'Google Gemini', hint: 'requires an API key (aistudio.google.com)' },
  { value: 'mistral', label: 'Mistral', hint: 'requires an API key (console.mistral.ai)' },
  { value: 'deepseek', label: 'DeepSeek', hint: 'requires an API key (platform.deepseek.com)' },
  { value: 'anthropic', label: 'Anthropic', hint: 'requires an API key' },
];

/** Where to create an API key for each provider that needs one (shown by `commitsmith init`). */
export const API_KEY_URLS = Object.freeze({
  'ollama-cloud': 'https://ollama.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  groq: 'https://console.groq.com/keys',
  openrouter: 'https://openrouter.ai/settings/keys',
  gemini: 'https://aistudio.google.com/apikey',
  mistral: 'https://console.mistral.ai/api-keys',
  deepseek: 'https://platform.deepseek.com/api_keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
});

export const PROVIDER_LABELS = Object.fromEntries(PROVIDER_OPTIONS.map((o) => [o.value, o.label]));
