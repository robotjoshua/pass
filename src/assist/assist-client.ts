import Anthropic from '@anthropic-ai/sdk';

/** The model that writes the shaders and their library entries. */
export const MODEL = 'claude-opus-5-5';

/**
 * If Claude declines a request, the API runs it again on another model
 * chosen for the reason it declined, inside the same call.
 */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** The tool Claude hands each version of the shader to PASS through. */
export const SUBMIT_TOOL: Anthropic.Beta.BetaTool = {
  name: 'submit_effect',
  description:
    'Hand PASS a complete version of the shader. PASS compiles it at low and high quality and returns the compiler errors, or, if it compiles, two pictures of the effect drawn over the author’s inputs at its default control values.',
  input_schema: {
    type: 'object',
    properties: {
      source: {
        type: 'string',
        description: 'The whole shader file, from the header block to the end of main.',
      },
    },
    required: ['source'],
    additionalProperties: false,
  },
  strict: true,
  // The shader streams in as it is written instead of arriving in one burst.
  eager_input_streaming: true,
};

/** A request that could not be finished, with a sentence to show the author. */
export class AssistError extends Error {}

// The dev server adds the real key on its way to the API (see
// `vite.config.ts`), so the page holds only this placeholder. The SDK asks
// for `dangerouslyAllowBrowser` because it cannot know that.
export const client = new Anthropic({
  baseURL: `${location.origin}${__PASS_ASSIST_PATH__}`,
  apiKey: 'added-by-the-dev-server',
  dangerouslyAllowBrowser: true,
});

/** A sentence for the author about a request that failed. */
export function describeFailure(error: unknown): AssistError {
  if (error instanceof Anthropic.APIUserAbortError) {
    return new AssistError('Stopped.');
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return new AssistError('The API key in .env.local was not accepted.');
  }
  if (error instanceof Anthropic.BadRequestError && /credit balance/i.test(error.message)) {
    return new AssistError('The API account has no credit left. Add some in the Claude Console.');
  }
  if (
    error instanceof Anthropic.BadRequestError &&
    error.message.includes('anthropic-workspace-id')
  ) {
    return new AssistError(
      'This key needs a workspace. Add ANTHROPIC_WORKSPACE_ID to .env.local, or use a key made in a workspace.',
    );
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AssistError('The API is busy or the rate limit was reached. Try again shortly.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AssistError('Could not reach the API. Check the connection and the dev server.');
  }
  if (error instanceof Anthropic.APIError) {
    return new AssistError(`The API returned an error: ${error.message}`);
  }
  return new AssistError(error instanceof Error ? error.message : 'Something went wrong.');
}
