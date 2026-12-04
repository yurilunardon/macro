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
/**
 * No byte for this long and the request is given up: a connection left hanging used to keep the
 * question "loading" for minutes, and everything queued behind it.
 */
const SILENCE_MS = 40_000;
/** For reading data, which thinks little: past this with nothing, another model is tried. */
const QUICK_SILENCE_MS = 20_000;

type RequestInit = {
  method?: string;
  body?: string;
  /** What has come so far, as it comes. */
  onProgress?: (body: string) => void;
  signal?: AbortSignal;
  /** What the request is, for the log: never the key. */
  label: string;
  silenceMs?: number;
};

type Response = { status: number; body: string; timedOut: boolean; cancelled: boolean };

/**
 * One request, through XMLHttpRequest rather than fetch: on iOS fetch gives up after a minute of
 * silence, and it can also hand over the answer piece by piece as it is written. Status 0 is a
 * request that never got an answer. Each one goes in the log, with its times.
 */
function request(url: string, init: RequestInit): Promise<Response> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const started = Date.now();
    let first: number | null = null;
    let last = started;
    let settled = false;
    const finish = (response: Response, note?: string) => {
      if (settled) return;
      settled = true;
      clearInterval(watch);
      init.signal?.removeEventListener('abort', cancel);
      log({
        at: new Date(started).toISOString(),
        what: init.label,
        status: response.cancelled ? -1 : response.status,
        ms: Date.now() - started,
        firstMs: first === null ? null : first - started,
        bytes: response.body.length,
        note: note ?? (response.status >= 300 ? errorNote(response.body) : undefined),
      });
      resolve(response);
    };
    const cancel = () => {
      xhr.abort();
      finish({ status: 0, body: '', timedOut: false, cancelled: true }, 'annullata');
    };
    const silence = init.silenceMs ?? SILENCE_MS;
    const watch = setInterval(() => {
      if (Date.now() - last < silence) return;
      xhr.abort();
      finish({ status: 0, body: '', timedOut: true, cancelled: false }, first === null ? `nessuna risposta in ${silence / 1000} s` : `ferma da ${silence / 1000} s`);
    }, 1000);
    if (init.signal?.aborted) return cancel();
    init.signal?.addEventListener('abort', cancel);
    xhr.open(init.method ?? 'GET', url);
    xhr.timeout = TIMEOUT_MS;
    if (init.body) xhr.setRequestHeader('Content-Type', 'application/json');
    const progress = init.onProgress;
    xhr.onprogress = () => {
      const now = Date.now();
      if (first === null) first = now;
      last = now;
      if (progress && xhr.status >= 200 && xhr.status < 300) progress(xhr.responseText ?? '');
    };
    xhr.onload = () => finish({ status: xhr.status, body: xhr.responseText ?? '', timedOut: false, cancelled: false });
    xhr.onerror = () => finish({ status: 0, body: '', timedOut: false, cancelled: false }, 'connessione interrotta');
    xhr.ontimeout = () => finish({ status: 0, body: '', timedOut: true, cancelled: false }, `oltre ${TIMEOUT_MS / 1000} s`);
    xhr.send(init.body ?? null);
  });
}

/** Google's own words on an error, short. */
function errorNote(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { error?: { status?: string; message?: string } };
    const text = [parsed.error?.status, parsed.error?.message].filter(Boolean).join(': ');
    return text ? text.slice(0, 160) : undefined;
  } catch {
    return body ? body.slice(0, 160) : undefined;
  }
}

// ---------- The log: the last requests, kept on the phone, to see where a question got stuck

export type GeminiLogEntry = {
  at: string;
  /** "Elenco modelli", "gemini-2.5-flash · veloce"… */
  what: string;
  /** -1 cancelled, 0 no answer. */
  status: number;
  ms: number;
  /** When the first byte came, if it did. */
  firstMs: number | null;
  bytes: number;
  note?: string;
};

const LOG_FILE = 'gemini-log.json';
const LOG_SIZE = 40;
let entries: GeminiLogEntry[] = loadLog();
const logListeners = new Set<() => void>();

function loadLog(): GeminiLogEntry[] {
  try {
    const file = new File(Paths.document, LOG_FILE);
    return file.exists ? (JSON.parse(file.textSync()) as GeminiLogEntry[]) : [];
  } catch {
    return [];
  }
}

function saveLog(): void {
  for (const listener of logListeners) listener();
  try {
    const file = new File(Paths.document, LOG_FILE);
    if (!file.exists) file.create();
    file.writeSync(JSON.stringify(entries));
  } catch {
    // On the web there is no file.
  }
}

function log(entry: GeminiLogEntry): void {
  entries = [entry, ...entries].slice(0, LOG_SIZE);
  saveLog();
}

/** A line of its own in the log: what was made of an answer that came. */
export function logNote(what: string, note: string): void {
  log({ at: new Date().toISOString(), what, status: 200, ms: 0, firstMs: null, bytes: 0, note });
}

export function clearGeminiLog(): void {
  entries = [];
  saveLog();
}

export function useGeminiLog(): GeminiLogEntry[] {
  return useSyncExternalStore(
    (listener) => {
      logListeners.add(listener);
      return () => {
        logListeners.delete(listener);
      };
    },
    () => entries,
  );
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
  /** Stops the question, queued or under way. */
  signal?: AbortSignal;
};

async function call(path: string, key: string, init: RequestInit, progress?: CoachProgress): Promise<unknown> {
  const url = `${API}/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;
  let response = await request(url, init);
  // A dropped connection or a short limit: once more, after a pause. A busy model (503) is not
  // asked again: it answered at once and then kept silent, so the next model is tried instead.
  const delay = response.status === 429 ? retryDelay(response.body) : null;
  if ((response.status === 0 && !response.timedOut && !response.cancelled) || (delay !== null && delay <= 20)) {
    const pause = delay !== null ? Math.round(delay + 0.5) : 2;
    progress?.onStatus?.(response.status === 429 ? `Limite del piano gratuito: riprovo tra ${pause} s` : 'Connessione persa: riprovo');
    await wait(delay !== null ? delay * 1000 + 500 : 1500);
    response = await request(url, init);
  }
  if (response.cancelled) throw Object.assign(new CoachError('Annullato'), { status: -1 });
  if (response.status === 0) {
    throw Object.assign(new CoachError(response.timedOut ? 'Gemini non risponde, riprova' : geminiErrorText(0, '')), { status: 0, timedOut: response.timedOut });
  }
  if (response.status < 200 || response.status >= 300) {
    throw Object.assign(new CoachError(geminiErrorText(response.status, response.body)), { status: response.status, body: response.body });
  }
  if (init.onProgress) return response.body;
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
    const result = (await call('models?pageSize=1000', key, { label: 'Elenco modelli' })) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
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
  return oneAtATime(() => (options.signal?.aborted ? Promise.reject(Object.assign(new CoachError('Annullato'), { status: -1 })) : ask(system, messages, schema, options))).finally(() => {
    queued -= 1;
  });
}

/** Questions waiting behind the one being answered. */
let queued = 0;

/** Models that answered "overloaded" or kept silent, until when they are tried last. */
const busyUntil = new Map<string, number>();
const BUSY_MS = 15 * 60 * 1000;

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
  const preferred = state.model && list.includes(state.model) ? [state.model, ...list.filter((m) => m !== state.model)] : list;
  // A model found overloaded a little while ago goes last.
  const now = Date.now();
  const order = [...preferred.filter((m) => (busyUntil.get(m) ?? 0) <= now), ...preferred.filter((m) => (busyUntil.get(m) ?? 0) > now)];
  const quick = options.quick === true;
  let last: unknown = null;
  let previous: string | null = null;
  for (const model of order.slice(0, 4)) {
    if (previous) options.onStatus?.(`${previous} è sovraccarico: provo con ${model}`);
    previous = model;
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
            signal: options.signal,
            silenceMs: quick ? QUICK_SILENCE_MS : SILENCE_MS,
            label: `${model}${thinking ? ` · ${Object.values(thinking)[0]}` : ''}${schema ? ' · dati' : ''}`,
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
      if (result.blocked || !result.text.trim()) logNote(model, result.blocked ? 'risposta bloccata' : `risposta vuota (${result.finishReason ?? 'senza motivo'})`);
      if (result.blocked) throw new CoachError('Gemini non ha voluto rispondere a questa domanda');
      const text = result.text.trim();
      if (!text) throw Object.assign(new CoachError(result.finishReason === 'SAFETY' ? 'Gemini non ha voluto rispondere a questa domanda' : 'Risposta vuota, riprova'), { status: result.finishReason === 'SAFETY' ? undefined : 500 });
      if (model !== state.model) set({ model });
      return text;
    } catch (e) {
      last = e;
      const { status, timedOut } = e as { status?: number; timedOut?: boolean };
      // A limit, a missing or busy model, a silent one, an empty answer: the next Flash may do.
      const silent = status === 0 && timedOut === true;
      if (status !== 429 && status !== 404 && !(status && status >= 500) && !silent) throw e;
      if (status === 503 || silent) busyUntil.set(model, Date.now() + BUSY_MS);
    }
  }
  throw last instanceof Error ? last : new CoachError('Gemini non risponde');
}

export function coachFailure(e: unknown): string {
  return e instanceof CoachError ? e.message : 'Qualcosa non è andato, riprova';
}

/**
 * A quick test outside the queue: the list of models, then a one-word answer. What happens is
 * in the log, step by step, with its times.
 */
export async function testGemini(signal?: AbortSignal): Promise<{ models: string[]; answer: string; ms: number; waiting: number }> {
  const key = state.key;
  if (!key) throw new CoachError('Manca la chiave di Gemini');
  const waiting = queued;
  const found = await models(key, true);
  const started = Date.now();
  const answer = await ask('Rispondi con una sola parola.', [{ role: 'user', text: 'Scrivi: ok' }], undefined, { quick: true, signal });
  return { models: found, answer, ms: Date.now() - started, waiting };
}
