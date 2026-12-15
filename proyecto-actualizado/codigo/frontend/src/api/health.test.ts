import { fetchHealth } from './health';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('fetchHealth', () => {
  it('returns the parsed response', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'ok' }));

    await expect(fetchHealth('http://api.test', fetchFn)).resolves.toEqual({ status: 'ok' });
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/health');
  });

  it('rejects a response that does not match the shared schema', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ status: 'down' }));

    await expect(fetchHealth('http://api.test', fetchFn)).rejects.toThrow();
  });
});
