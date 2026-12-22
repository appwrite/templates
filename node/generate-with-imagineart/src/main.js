import { getStaticFile, throwIfMissing } from './utils.js';

const API_BASE = 'https://api.imagine.art/v1';
const MODEL = 'imagineart-2.0';
// Aspect ratios the imagineart-2.0 model accepts (see GET /v1/models).
const ASPECT_RATIOS = [
  '1:1',
  '9:16',
  '16:9',
  '4:3',
  '3:4',
  '2:3',
  '3:2',
  '21:9',
  '4:5',
  '5:4',
];
const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 9 * 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function apiRequest(path, apiKey, deadline, options = {}) {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    throw new Error('Timed out waiting for the ImagineArt API');
  }

  // Bound the whole request, including reading the body, by the same
  // deadline as the polling loop. Otherwise a stalled connection would
  // keep the function running past its documented limit.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remainingMs);
  let response;
  let body;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    body = await response.json().catch((e) => {
      if (controller.signal.aborted) {
        throw e;
      }
      return null;
    });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new Error('Timed out waiting for the ImagineArt API');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const message =
      body?.data?.error || body?.error || body?.message || response.statusText;
    throw new Error(`ImagineArt API error (${response.status}): ${message}`);
  }
  return body?.data;
}

async function generateImage(apiKey, prompt, aspectRatio) {
  const input = { prompt };
  if (aspectRatio) {
    input.aspect_ratio = aspectRatio;
  }

  // One deadline covers submitting and polling, so no single stalled
  // request can push the function past the limit.
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  // Generation is asynchronous: submitting returns 202 with a pending
  // generation, which we then poll until it completes or fails.
  let generation = await apiRequest('/image/generate', apiKey, deadline, {
    method: 'POST',
    body: JSON.stringify({ model: MODEL, input }),
  });

  while (generation.status === 'pending' || generation.status === 'processing') {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error(
        `Timed out waiting for generation ${generation.id} to finish`
      );
    }
    await sleep(Math.min(POLL_INTERVAL_MS, remainingMs));
    generation = await apiRequest(
      `/generations/${generation.id}/status`,
      apiKey,
      deadline
    );
  }

  if (generation.status !== 'completed') {
    throw new Error(
      generation.error || `Generation ${generation.id} ${generation.status}`
    );
  }

  const image = generation.images?.[0];
  const src = typeof image === 'string' ? image : image?.url;
  if (!src) {
    throw new Error(`Generation ${generation.id} completed without an image`);
  }
  return src;
}

export default async ({ req, res, error }) => {
  throwIfMissing(process.env, ['IMAGINE_API_KEY']);

  if (req.method === 'GET') {
    return res.text(getStaticFile('index.html'), 200, {
      'Content-Type': 'text/html; charset=utf-8',
    });
  }

  const { prompt, aspectRatio } = req.bodyJson ?? {};
  if (!prompt || typeof prompt !== 'string') {
    return res.json(
      { ok: false, error: 'Missing required field `prompt`' },
      400
    );
  }
  if (aspectRatio !== undefined && !ASPECT_RATIOS.includes(aspectRatio)) {
    return res.json(
      {
        ok: false,
        error: `\`aspectRatio\` must be one of: ${ASPECT_RATIOS.join(', ')}`,
      },
      400
    );
  }

  try {
    const src = await generateImage(
      process.env.IMAGINE_API_KEY,
      prompt,
      aspectRatio
    );
    return res.json({ ok: true, src });
  } catch (e) {
    error(e);
    return res.json({ ok: false, error: 'Failed to generate image' }, 500);
  }
};
