import { loadConfig } from '../config.mjs';
import { streamLines, wrapTimeoutError } from './stream.mjs';

/**
 * Output-token cap. api.openai.com's newer models reject `max_tokens` and want `max_completion_tokens`; every
 * other OpenAI-compatible host (OpenRouter, Groq, vLLM, ...) understands `max_tokens`.
 */
export function outputCap(provider, limit) {
  return provider === 'openai' ? { max_completion_tokens: limit } : { max_tokens: limit };
}

/** OpenAI (and any OpenAI-compatible endpoint via COMMITSMITH_HOST — Groq, Together, OpenRouter, a self-hosted vLLM/LM Studio server, etc.): SSE "data: {...}" lines. */
export async function callOpenAiOnce(prompt, model, spinner) {
  const { HOST, API_KEY, MAX_TOKENS, PROVIDER } = await loadConfig();
  try {
    return await streamLines(
      `${HOST}/chat/completions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({
          model,
          stream: true,
          temperature: 0.15,
          ...outputCap(PROVIDER, MAX_TOKENS),
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }],
        }),
      },
      {
        onLine: (line) => {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) return '';
          const data = trimmed.slice(5).trim();
          if (!data || data === '[DONE]') return '';
          try {
            const chunk = JSON.parse(data);
            return chunk.choices?.[0]?.delta?.content ?? '';
          } catch {
            return '';
          }
        },
        onProgress: (full) => {
          if (spinner) spinner.text = `Generating with ${model}... (${full.length} chars received)`;
        },
      }
    );
  } catch (err) {
    throw await wrapTimeoutError(err, model);
  }
}
