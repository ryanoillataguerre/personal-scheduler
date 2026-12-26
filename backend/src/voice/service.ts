// Speech to text. The recording goes to the voice container on the same
// machine, and is kept nowhere.
import { config } from '../utils/env.js';
import {
  BadGatewayError,
  BadRequestError,
  UnprocessableEntityError,
} from '../utils/errors/index.js';
import logger from '../utils/logger.js';

const TIMEOUT_MS = 60_000;

class VoiceService {
  /** Whether this server has a voice container to ask. */
  static configured(): boolean {
    return config.voiceUrl !== '';
  }

  /** What was said, as Whisper wrote it down. Empty when nothing was heard. */
  async transcribe(audio: unknown): Promise<string> {
    if (!VoiceService.configured()) {
      throw new BadRequestError('Voice is not set up on this server.');
    }
    if (!Buffer.isBuffer(audio) || !audio.length) {
      throw new BadRequestError('There is no recording in that.');
    }
    let res: Response;
    try {
      res = await fetch(`${config.voiceUrl}/transcribe`, {
        method: 'POST',
        body: new Uint8Array(audio),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      logger.error('The voice container did not answer:', e);
      throw new BadGatewayError(
        "The voice service isn't answering. Type it instead."
      );
    }
    if (res.status >= 400 && res.status < 500) {
      throw new UnprocessableEntityError("That recording couldn't be read.");
    }
    if (!res.ok) {
      throw new BadGatewayError(
        "The voice service couldn't do that. Type it instead."
      );
    }
    const { text } = (await res.json()) as { text?: unknown };
    return typeof text === 'string' ? text.trim() : '';
  }
}

export default VoiceService;
