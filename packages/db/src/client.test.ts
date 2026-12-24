import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from './client.ts';

/** A server that never answers: the request ends only when it is aborted. */
function hangingFetch() {
  return vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason as Error);
        });
      }),
  );
}

describe('fetchWithTimeout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('gives up on a request that never gets an answer', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', hangingFetch());
    const request = fetchWithTimeout('https://example.test/rpc', {}, 1000);
    const failed = expect(request).rejects.toThrow('The request took too long');
    await vi.advanceTimersByTimeAsync(1000);
    await failed;
  });

  it('still lets the caller cancel', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const caller = new AbortController();
    const request = fetchWithTimeout('https://example.test/rpc', { signal: caller.signal }, 60_000);
    caller.abort(new Error('cancelled'));
    await expect(request).rejects.toThrow('cancelled');
  });

  it('passes an answer straight through', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('ok'))),
    );
    const answer = await fetchWithTimeout('https://example.test/rpc');
    expect(await answer.text()).toBe('ok');
  });
});
