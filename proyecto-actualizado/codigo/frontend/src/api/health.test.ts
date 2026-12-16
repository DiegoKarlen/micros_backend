import { fetchHealth } from './health';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('fetchHealth', () => {
  it('returns the parsed response', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'ok', database: 'up' }));

    await expect(fetchHealth('http://api.test', fetchFn)).resolves.toEqual({ status: 'ok', database: 'up' });
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/api/v1/health');
  });

  it('rejects a response that does not match the shared schema', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'down' }));

    await expect(fetchHealth('http://api.test', fetchFn)).rejects.toThrow();
  });

  it('rejects when the API answers with an error status', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'degraded', database: 'down' }, 503));

    await expect(fetchHealth('http://api.test', fetchFn)).rejects.toThrow(/503/);
  });
});
