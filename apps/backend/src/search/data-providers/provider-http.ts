import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable } from '@nestjs/common';

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly calls: number,
    readonly retryAt?: number,
  ) {
    super(message);
  }
}

export function retryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? now + Math.ceil(seconds * 1000) : undefined;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(timestamp, now) : undefined;
}

export type ProviderName = 'enterprises' | 'geo' | 'ign';
export interface ProviderResponse {
  data: unknown;
  calls: number;
}
export interface RequestCoordinator {
  get(provider: ProviderName, url: URL, maxBytes?: number): Promise<ProviderResponse>;
}

export function boundedInt(
  value: string | undefined,
  fallback: number,
  maximum: number,
  minimum = 1,
): number {
  const number = Number(value);
  return Math.min(
    maximum,
    Math.max(minimum, value !== undefined && Number.isInteger(number) ? number : fallback),
  );
}

class ProviderQueue {
  tail: Promise<void> = Promise.resolve();
  nextStart = 0;
  blockedUntil = 0;
  success = 0;
  waiting = 0;
  constructor(
    public rate: number,
    readonly ceiling: number,
  ) {}
}

const responseLimit = 12 * 1024 * 1024;

@Injectable()
export class ProviderHttp implements RequestCoordinator {
  private readonly queues: Record<ProviderName, ProviderQueue> = {
    enterprises: new ProviderQueue(
      boundedInt(process.env.SEARCH_START_RPS, 3, boundedInt(process.env.SEARCH_MAX_RPS, 5, 6)),
      boundedInt(process.env.SEARCH_MAX_RPS, 5, 6),
    ),
    geo: new ProviderQueue(3, 5),
    ign: new ProviderQueue(3, 5),
  };
  private readonly inFlight = new Map<string, Promise<ProviderResponse>>();

  async get(provider: ProviderName, url: URL, maxBytes = responseLimit): Promise<ProviderResponse> {
    const key = provider + url.href;
    const existing = this.inFlight.get(key);
    if (existing) return { ...(await existing), calls: 0 };
    const pending = this.request(this.queues[provider], url, maxBytes);
    this.inFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async request(
    queue: ProviderQueue,
    url: URL,
    maxBytes: number,
  ): Promise<ProviderResponse> {
    if (queue.waiting >= 40)
      throw new ProviderError('File du fournisseur occupée.', 0, Date.now() + 2000);
    queue.waiting++;
    let release!: () => void;
    const previous = queue.tail;
    queue.tail = new Promise((resolve) => {
      release = resolve;
    });
    const wait = new AbortController();
    const acquired = await Promise.race([
      previous.then(() => true),
      sleep(9000, false, { signal: wait.signal }).catch(() => false),
    ]);
    wait.abort();
    if (!acquired) {
      void previous.then(() => {
        queue.waiting--;
        release();
      });
      throw new ProviderError('File du fournisseur occupée.', 0, Date.now() + 2000);
    }
    queue.waiting--;
    let calls = 0;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const now = Date.now();
        const delay = Math.max(queue.nextStart, queue.blockedUntil) - now;
        if (queue.blockedUntil - now > 1500) {
          throw new ProviderError('Le fournisseur ralentit les appels.', calls, queue.blockedUntil);
        }
        if (delay > 0) await sleep(delay);
        queue.nextStart = Date.now() + Math.ceil(1000 / queue.rate);
        let response: Response;
        try {
          calls++;
          response = await fetch(url, {
            signal: AbortSignal.timeout(6000),
            redirect: 'error',
            headers: {
              Accept: 'application/json',
              'User-Agent':
                process.env.SEARCH_USER_AGENT ||
                'ProspectionZonePro/0.4 (application locale de recherche B2B)',
            },
          });
        } catch {
          if (attempt === 2) throw new ProviderError('Le fournisseur ne répond pas.', calls);
          await sleep(250 * 2 ** attempt + Math.floor(Math.random() * 200));
          continue;
        }
        if (response.status === 429) {
          await response.body?.cancel();
          queue.rate = Math.max(1, Math.floor(queue.rate / 2));
          queue.success = 0;
          const timestamp = Date.now();
          const backoff = 500 * 2 ** attempt + Math.floor(Math.random() * 200);
          queue.blockedUntil = Math.max(
            timestamp + backoff,
            retryAfter(response.headers.get('retry-after'), timestamp) ?? 0,
          );
          if (attempt === 2)
            throw new ProviderError(
              'Le fournisseur limite temporairement les appels.',
              calls,
              queue.blockedUntil,
            );
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status >= 500 && attempt < 2) {
            await sleep(250 * 2 ** attempt + Math.floor(Math.random() * 200));
            continue;
          }
          throw new ProviderError(
            `Réponse du fournisseur indisponible (HTTP ${response.status}).`,
            calls,
          );
        }
        const data = await this.readJson(response, maxBytes, calls);
        if (++queue.success >= 24) {
          queue.rate = Math.min(queue.rate + 1, queue.ceiling);
          queue.success = 0;
        }
        return { data, calls };
      }
      throw new ProviderError('Le fournisseur ne répond pas.', calls);
    } finally {
      release();
    }
  }

  private async readJson(response: Response, maxBytes: number, calls: number): Promise<unknown> {
    const reader = response.body?.getReader();
    if (!reader) throw new ProviderError('Réponse vide du fournisseur.', calls);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new ProviderError('Réponse du fournisseur trop volumineuse.', calls);
        }
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError('Réponse du fournisseur illisible.', calls);
    } finally {
      reader.releaseLock();
    }
  }
}
