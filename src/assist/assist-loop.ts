import Anthropic from '@anthropic-ai/sdk';
import type { AssistRequest } from './assist-prompt';
import { MAX_ATTEMPTS, firstMessage, systemPrompt } from './assist-prompt';
import type { TrialPictures, TrialResult } from './trial-render';
import { TRIAL_MOMENTS, TrialRenderer } from './trial-render';

/** The model that writes the shaders. */
const MODEL = 'claude-opus-5-5';

/**
 * How hard Claude thinks. A shader has to compile and look right, which is
 * worth more thought than this model gives by default.
 */
const EFFORT = 'high';

/** Room for thinking and a long, fully commented shader in one reply. */
const MAX_TOKENS = 64000;

/**
 * If Claude declines a request, the API runs it again on another model
 * chosen for the reason it declined, inside the same call.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** The tool Claude hands each version of the shader to PASS through. */
const SUBMIT_TOOL: Anthropic.Beta.BetaTool = {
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

/** What a finished request gives back. */
export interface AssistResult {
  /** The last version of the shader that compiled. */
  readonly source: string;
  /** Claude's one or two sentences on what it made. */
  readonly note: string;
}

/** What the loop needs from the rest of PASS. */
export interface AssistContext {
  /** The live inputs as the effects see them, which each version is tried on. */
  readonly pictures: TrialPictures;
  /** The preview's width over its height, which the trial pictures share. */
  readonly aspect: number;
  /** Called with a short line on what is happening now. */
  readonly onStatus: (status: string) => void;
  /** Aborted when the author presses Stop. */
  readonly signal: AbortSignal;
}

/** A request that could not be finished, with a sentence to show the author. */
export class AssistError extends Error {}

// The dev server adds the real key on its way to the API (see
// `vite.config.ts`), so the page holds only this placeholder. The SDK asks
// for `dangerouslyAllowBrowser` because it cannot know that.
const client = new Anthropic({
  baseURL: `${location.origin}${__PASS_ASSIST_PATH__}`,
  apiKey: 'added-by-the-dev-server',
  dangerouslyAllowBrowser: true,
});

/**
 * Ask Claude for a shader and work with it until it is done: Claude writes a
 * version, PASS tries it and reports back, and Claude fixes or refines it.
 * Resolves with the last version that compiled.
 */
export async function runAssist(
  request: AssistRequest,
  context: AssistContext,
): Promise<AssistResult> {
  const trial = TrialRenderer.create(context.pictures, context.aspect);
  if (!trial) {
    throw new AssistError('The browser would not open a second WebGL2 context to try shaders in.');
  }
  try {
    return await converse(request, trial, context);
  } finally {
    trial.dispose();
  }
}

/** The conversation itself: Claude writes, PASS tries, until Claude is done. */
async function converse(
  request: AssistRequest,
  trial: TrialRenderer,
  context: AssistContext,
): Promise<AssistResult> {
  const { onStatus, signal } = context;
  const messages: Anthropic.Beta.BetaMessageParam[] = [firstMessage(request)];
  const system = systemPrompt();
  let attempts = 0;
  let compiled: string | null = null;
  let unreadable = 0;
  // After the last version Claude may submit, it gets one more turn with
  // the tool switched off, to say what it made.
  let closing = false;

  onStatus('Thinking');
  for (;;) {
    const stream = client.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        output_config: { effort: EFFORT },
        system,
        tools: [SUBMIT_TOOL],
        tool_choice: { type: closing ? 'none' : 'auto' },
        messages,
        // Each turn of the loop repeats the turns before it, so the
        // conversation so far is cached as well as the system prompt.
        cache_control: { type: 'ephemeral' },
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      },
      { signal },
    );
    stream.on('streamEvent', (event) => {
      if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
        onStatus(`Writing version ${attempts + 1}`);
      }
    });

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      unreadable = 0;
    } catch (error) {
      // A shader streamed in pieces can arrive as JSON that will not parse,
      // and a connection can drop. Both are worth one more try; an error the
      // API itself returned, or the author pressing Stop, is not.
      if (error instanceof Anthropic.APIError || signal.aborted || unreadable >= 1) {
        throw describeFailure(error);
      }
      unreadable += 1;
      continue;
    }

    if (message.stop_reason === 'refusal') {
      throw new AssistError('Claude declined this request.');
    }
    const submissions = message.content.filter(
      (block): block is Anthropic.Beta.BetaToolUseBlock =>
        block.type === 'tool_use' && block.name === SUBMIT_TOOL.name,
    );
    if (submissions.length === 0) {
      if (compiled === null) {
        throw new AssistError('Claude stopped before writing a shader that compiles.');
      }
      return { source: compiled, note: replyText(message) };
    }
    if (message.stop_reason === 'max_tokens') {
      throw new AssistError('The reply ran out of room before the shader was finished.');
    }

    messages.push({ role: 'assistant', content: message.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const submission of submissions) {
      const source = readSource(submission.input);
      if (source === null) {
        results.push({
          type: 'tool_result',
          tool_use_id: submission.id,
          is_error: true,
          content: 'The input was not a shader. Send the whole file as `source`.',
        });
        continue;
      }
      attempts += 1;
      const outcome = trial.run(source);
      if (outcome.ok) {
        compiled = source;
      }
      onStatus(describeOutcome(outcome, attempts));
      results.push(resultFor(submission.id, outcome, attempts));
    }
    messages.push({ role: 'user', content: results });

    if (attempts >= MAX_ATTEMPTS) {
      if (compiled === null) {
        throw new AssistError(`None of the ${MAX_ATTEMPTS} versions compiled.`);
      }
      closing = true;
      onStatus('Finishing');
    }
  }
}

/** The shader in a tool call, or null if the input is not the shape the tool asks for. */
function readSource(input: unknown): string | null {
  if (typeof input !== 'object' || input === null || !('source' in input)) {
    return null;
  }
  const { source } = input;
  return typeof source === 'string' && source.trim() !== '' ? source : null;
}

/** The line the author sees after each version is tried. */
function describeOutcome(outcome: TrialResult, attempt: number): string {
  if (outcome.ok) {
    return `Version ${attempt} compiled. Claude is looking at it`;
  }
  const count = outcome.errors.length === 1 ? '1 error' : `${outcome.errors.length} errors`;
  return `Version ${attempt}: ${count}. Claude is fixing it`;
}

/** What PASS tells Claude about one version: its errors, or its pictures. */
function resultFor(
  id: string,
  outcome: TrialResult,
  attempt: number,
): Anthropic.Beta.BetaToolResultBlockParam {
  const left = MAX_ATTEMPTS - attempt;
  const remaining =
    left === 0
      ? 'That was the last version you may submit. Now reply with your note on the last version that compiled.'
      : `You may submit ${left} more.`;
  if (!outcome.ok) {
    const errors = outcome.errors
      .map(({ line, message }) => (line === null ? message : `Line ${line}: ${message}`))
      .join('\n');
    return {
      type: 'tool_result',
      tool_use_id: id,
      is_error: true,
      content: `It did not compile at ${outcome.quality} quality.\n${errors}\n${remaining}`,
    };
  }
  const moments = TRIAL_MOMENTS.map((seconds) => `${seconds} s`).join(' and ');
  return {
    type: 'tool_result',
    tool_use_id: id,
    content: [
      {
        type: 'text',
        text: `It compiled at low and high quality. Here it is at ${moments}, at its default values, transition progress 0.5 and the pointer in the middle. ${remaining}`,
      },
      ...outcome.pictures.map((data): Anthropic.Beta.BetaImageBlockParam => ({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data },
      })),
    ],
  };
}

/** The text of Claude's last reply, which is its note on what it made. */
function replyText(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .flatMap((block) => (block.type === 'text' ? [block.text.trim()] : []))
    .filter((text) => text !== '')
    .join(' ');
}

/** A sentence for the author about a request that failed. */
function describeFailure(error: unknown): AssistError {
  if (error instanceof Anthropic.APIUserAbortError) {
    return new AssistError('Stopped.');
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return new AssistError('The API key in .env.local was not accepted.');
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
