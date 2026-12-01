/**
 * The one interface every AI provider implements (docs/architecture.md §8). The rest of the
 * app never sees an SDK or an HTTP call: it asks for JSON matching a schema and gets text back.
 * Swapping Gemini for another provider means writing one new adapter, nothing else.
 */
export type GenerateJsonRequest = {
  /** Instructions: role, rules, output format. */
  system: string;
  /** The task itself, built from data the app chose (never raw database access). */
  user: string;
  /** Which structured output this is, e.g. "plan". The mock provider switches on it. */
  schemaName: string;
  /** JSON Schema the reply must follow; providers that support it enforce it while generating. */
  jsonSchema: Record<string, unknown>;
  timeoutMs: number;
};

export type Usage = { inputTokens?: number; outputTokens?: number };

export type GenerateJsonResult = { text: string; usage?: Usage };

export interface LlmProvider {
  /** Stored with each request and draft, e.g. "gemini" or "mock". */
  readonly name: string;
  readonly model: string;
  generateJson(req: GenerateJsonRequest): Promise<GenerateJsonResult>;
}

/**
 * The provider couldn't give an answer at all (as opposed to giving a bad one).
 * `code` is safe to store and show: it never contains the provider's response body,
 * which could echo the prompt or include account details.
 */
export class ProviderError extends Error {
  constructor(
    public readonly code: 'TIMEOUT' | 'NETWORK' | 'RATE_LIMITED' | `HTTP_${number}`,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
