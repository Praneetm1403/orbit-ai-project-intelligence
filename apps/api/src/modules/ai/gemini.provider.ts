import { ProviderError, type GenerateJsonRequest, type LlmProvider } from './provider';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
};

/**
 * Google Gemini through its REST API (`models.generateContent`), using plain `fetch` rather
 * than an SDK: one request shape, no extra dependency, and every byte that leaves the server
 * is visible here.
 *
 * - The key goes in a header, never in the URL (URLs end up in logs).
 * - `responseMimeType: application/json` + `responseJsonSchema` ask Gemini to produce JSON
 *   in our shape. We still validate everything ourselves: "asked for" isn't "guaranteed".
 * - A timeout aborts the request; failures become a `ProviderError` with a safe code. The
 *   response body of a failed call is never read into an error or a log.
 */
export function createGeminiProvider(opts: {
  apiKey: string;
  model: string;
  fetchFn?: typeof fetch;
}): LlmProvider {
  const fetchFn = opts.fetchFn ?? fetch;
  return {
    name: 'gemini',
    model: opts.model,
    async generateJson(req: GenerateJsonRequest) {
      let res: Response;
      try {
        res = await fetchFn(
          `${API_BASE}/models/${encodeURIComponent(opts.model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: req.system }] },
              contents: [{ role: 'user', parts: [{ text: req.user }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                responseJsonSchema: req.jsonSchema,
                temperature: 0.2,
              },
            }),
            signal: AbortSignal.timeout(req.timeoutMs),
          },
        );
      } catch (err) {
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          throw new ProviderError('TIMEOUT', `Gemini did not answer within ${req.timeoutMs} ms`);
        }
        throw new ProviderError('NETWORK', 'Could not reach Gemini');
      }

      if (res.status === 429) throw new ProviderError('RATE_LIMITED', 'Gemini quota exceeded');
      if (!res.ok) throw new ProviderError(`HTTP_${res.status}`, `Gemini returned ${res.status}`);

      let body: GeminiResponse;
      try {
        body = (await res.json()) as GeminiResponse;
      } catch {
        return { text: '' }; // unreadable: treated as invalid output and retried
      }
      // Join the answer's text parts; skip "thought" parts some models can return.
      const text = (body.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('');
      return {
        text,
        usage: {
          inputTokens: body.usageMetadata?.promptTokenCount,
          outputTokens: body.usageMetadata?.candidatesTokenCount,
        },
      };
    },
  };
}
