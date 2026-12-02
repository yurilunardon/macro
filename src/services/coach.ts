/**
 * The coach's model: Gemini, with the user's own key. The key stays on this phone only, in a file
 * of its own: it is not in the database, so neither the backup file nor the online copy carries it.
 */
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { geminiErrorText, messageForModel, pickModels, readStream, thinkingChoices, type CoachMessage } from '@/lib/coach';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const STORE = 'coach.json';
/** Used when the list of models cannot be read. */
const FALLBACK_MODELS = ['gemini-2.5-flash'];

export type CoachKeyState = { key: string | null; /** The model that answered last. */ model: string | null };

export class CoachError extends Error {}

let state: CoachKeyState = load();
const listeners = new Set<() => void>();

function load(): CoachKeyState {
  const empty: CoachKeyState = { key: null, model: null };
  try {
    const file = new File(Paths.document, STORE);
    if (!file.exists) return empty;
    return { ...empty, ...(JSON.parse(file.textSync()) as Partial<CoachKeyState>) };
  } catch {
    return empty;
  }
}

function set(change: Partial<CoachKeyState>): void {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
  try {
    const file = new File(Paths.document, STORE);
    if (!file.exists) file.create();
    file.writeSync(JSON.stringify(state));
  } catch {
    // On the web there is no file: it lasts until the page is closed.
  }
}

export function useCoachKey(): CoachKeyState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => state,
  );
}

/** Long enough for a long answer; the phone's own limit (60 s with no bytes) would cut it. */
const TIMEOUT_MS = 150_000;

type RequestInit = { method?: string; body?: string; /** What has come so far, as it comes. */ onProgress?: (body: string) => void };

/**
 * One request, through XMLHttpRequest rather than fetch: on iOS fetch gives up after a minute of
 * silence, and it can also hand over the answer piece by piece as it is written. Status 0 is a
 * request that never got an answer.
 */
function request(url: string, init?: RequestInit): Promise<{ status: number; body: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(init?.method ?? 'GET', url);
    xhr.timeout = TIMEOUT_MS;
    if (init?.body) xhr.setRequestHeader('Content-Type', 'application/json');
    const progress = init?.onProgress;
    if (progress) {
      xhr.onprogress = () => {
        if (xhr.status >= 200 && xhr.status < 300) progress(xhr.responseText ?? '');
      };
    }
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText ?? '', timedOut: false });
    xhr.onerror = () => resolve({ status: 0, body: '', timedOut: false });
    xhr.ontimeout = () => resolve({ status: 0, body: '', timedOut: true });
    xhr.send(init?.body ?? null);
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The seconds Google asks to wait after a limit, when it says so. */
function retryDelay(body: string): number | null {
  const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return match ? Number(match[1]) : null;
}

/** What the coach is doing, said while the user waits. */
export type CoachProgress = {
  /** The answer so far, while it is written. */
  onText?: (text: string) => void;
  /** A line on why it takes long: a busy model, another one tried. */
  onStatus?: (status: string) => void;
};

async function call(path: string, key: string, init?: RequestInit, progress?: CoachProgress): Promise<unknown> {
  const url = `${API}/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;
  let response = await request(url, init);
  // A dropped connection, a busy model or a short limit: once more, after a pause, before giving up.
  const delay = response.status === 429 ? retryDelay(response.body) : null;
  if ((response.status === 0 && !response.timedOut) || response.status === 503 || (delay !== null && delay <= 20)) {
    const pause = delay !== null ? Math.round(delay + 0.5) : 2;
    progress?.onStatus?.(response.status === 429 ? `Limite del piano gratuito: riprovo tra ${pause} s` : response.status === 503 ? `Gemini è occupato: riprovo tra ${pause} s` : 'Connessione persa: riprovo');
    await wait(delay !== null ? delay * 1000 + 500 : 1500);
    response = await request(url, init);
  }
  if (response.status === 0) {
    throw Object.assign(new CoachError(response.timedOut ? 'Gemini ci ha messo troppo a rispondere, riprova' : geminiErrorText(0, '')), { status: 0 });
  }
  if (response.status < 200 || response.status >= 300) {
    throw Object.assign(new CoachError(geminiErrorText(response.status, response.body)), { status: response.status, body: response.body });
  }
  if (init?.onProgress) return response.body;
  try {
    return JSON.parse(response.body);
  } catch {
    throw new CoachError('Risposta di Gemini illeggibile, riprova');
  }
}

/** The models found for the key, read once in a while rather than before every question. */
let listed: { key: string; at: number; models: string[] } | null = null;
const LIST_MS = 6 * 60 * 60 * 1000;

async function models(key: string, fresh = false): Promise<string[]> {
  if (!fresh && listed && listed.key === key && Date.now() - listed.at < LIST_MS) return listed.models;
  try {
    const result = (await call('models?pageSize=1000', key)) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const picked = pickModels(result.models ?? []);
    const found = picked.length > 0 ? picked : FALLBACK_MODELS;
    listed = { key, at: Date.now(), models: found };
    return found;
  } catch (e) {
    // A wrong key is said at once; anything else, the usual model is tried.
    if ((e as { status?: number }).status === 400 || (e as { status?: number }).status === 403) throw e;
    return FALLBACK_MODELS;
  }
}

/** Questions go one at a time: two at once on the free plan meet the per-minute limit sooner. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

/** Checks the key with Google and keeps it. */
export async function saveCoachKey(key: string): Promise<void> {
  const trimmed = key.trim();
  const found = await models(trimmed, true);
  set({ key: trimmed, model: found[0] ?? null });
}

export function forgetCoachKey(): void {
  set({ key: null, model: null });
}

/**
 * One answer to the conversation. The model that answered last goes first; on a limit or a missing
 * model the next Flash is tried.
 */
export function askCoach(
  system: string,
  messages: readonly Pick<CoachMessage, 'role' | 'text' | 'about' | 'context'>[],
  /** The JSON shape the answer must have; without it, plain text. */
  schema?: object,
  options: CoachProgress & {
    /** Reading data rather than giving advice: the model thinks as little as it can. */
    quick?: boolean;
  } = {},
): Promise<string> {
  if (queued > 0) options.onStatus?.('Aspetto che finisca la domanda di prima');
  queued += 1;
  return oneAtATime(() => ask(system, messages, schema, options)).finally(() => {
    queued -= 1;
  });
}

/** Questions waiting behind the one being answered. */
let queued = 0;

/** The setting each model took last, so a refused one is not tried at every question. */
const thinkingTaken = new Map<string, number>();

async function ask(
  system: string,
  messages: readonly Pick<CoachMessage, 'role' | 'text' | 'about' | 'context'>[],
  schema: object | undefined,
  options: CoachProgress & { quick?: boolean },
): Promise<string> {
  const key = state.key;
  if (!key) throw new CoachError('Manca la chiave di Gemini');
  const list = await models(key);
  const order = state.model && list.includes(state.model) ? [state.model, ...list.filter((m) => m !== state.model)] : list;
  const quick = options.quick === true;
  let last: unknown = null;
  for (const [n, model] of order.slice(0, 3).entries()) {
    if (n > 0) options.onStatus?.(`Provo con ${model}`);
    try {
      // Streamed: the answer shows as it is written, and the connection is never silent for long.
      const generate = (thinking: object | null) =>
        call(
          `models/${model}:streamGenerateContent?alt=sse`,
          key,
          {
            method: 'POST',
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: messages.map((m) => ({ role: m.role, parts: [{ text: messageForModel(m) }] })),
              generationConfig: {
                ...(schema ? { responseMimeType: 'application/json', responseSchema: schema } : {}),
                ...(thinking ? { thinkingConfig: thinking } : {}),
              },
            }),
            onProgress: (body) => {
              if (!options.onText) return;
              const so = readStream(body).text;
              if (so) options.onText(so);
            },
          },
          options,
        ) as Promise<string>;
      const choices = thinkingChoices(model, quick);
      const cacheKey = `${model}:${quick ? 'quick' : 'normal'}`;
      let at = thinkingTaken.get(cacheKey) ?? 0;
      let body: string;
      for (;;) {
        try {
          body = await generate(choices[at]);
          break;
        } catch (e) {
          const { status, body: error } = e as { status?: number; body?: string };
          if (at >= choices.length - 1 || status !== 400 || !/thinking/i.test(error ?? '')) throw e;
          at += 1;
          thinkingTaken.set(cacheKey, at);
        }
      }
      const result = readStream(body);
      if (result.blocked) throw new CoachError('Gemini non ha voluto rispondere a questa domanda');
      const text = result.text.trim();
      if (!text) throw Object.assign(new CoachError(result.finishReason === 'SAFETY' ? 'Gemini non ha voluto rispondere a questa domanda' : 'Risposta vuota, riprova'), { status: result.finishReason === 'SAFETY' ? undefined : 500 });
      if (model !== state.model) set({ model });
      return text;
    } catch (e) {
      last = e;
      const status = (e as { status?: number }).status;
      // A limit, a missing or busy model, an empty answer: the next Flash may do.
      if (status !== 429 && status !== 404 && !(status && status >= 500)) throw e;
    }
  }
  throw last instanceof Error ? last : new CoachError('Gemini non risponde');
}

export function coachFailure(e: unknown): string {
  return e instanceof CoachError ? e.message : 'Qualcosa non è andato, riprova';
}
