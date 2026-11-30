import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from './auth';
import { ApiError, apiFetch } from './client';
import * as credits from './credits';
import * as entries from './entries';
import { getHeatMap } from './heatmap';
import * as todos from './todos';

const fetchMock = vi.fn();
const reply = (status: number, body: unknown = {}) => ({
  ok: status < 400,
  status,
  statusText: 'Status text',
  json: () => Promise.resolve(body),
  text: () => Promise.resolve(typeof body === 'string' ? body : ''),
});

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(reply(200, { fine: true }));
  vi.stubGlobal('fetch', fetchMock);
});

describe('apiFetch', () => {
  it('sends JSON with the session token and returns the body', async () => {
    localStorage.setItem('session_token', 'abc');
    await expect(apiFetch('/x', { headers: { 'X-Extra': '1' } })).resolves.toEqual({ fine: true });
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'application/json',
      'X-Extra': '1',
      Authorization: 'Bearer abc',
    });
  });

  it('sends no Authorization header when signed out', async () => {
    await apiFetch('/x');
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });

  it('returns nothing for 204', async () => {
    fetchMock.mockResolvedValue(reply(204));
    await expect(apiFetch('/x')).resolves.toBeUndefined();
  });

  it('clears the session and goes to the login page on 401', async () => {
    const replace = vi.fn();
    vi.stubGlobal('location', { replace });
    localStorage.setItem('session_token', 'abc');
    localStorage.setItem('username', 'sam');
    fetchMock.mockResolvedValue(reply(401, 'nope'));

    await expect(apiFetch('/x')).rejects.toMatchObject({ status: 401, message: 'nope' });

    expect(localStorage.getItem('session_token')).toBeNull();
    expect(localStorage.getItem('username')).toBeNull();
    expect(replace).toHaveBeenCalledWith('/login');
  });

  it.each([
    ['an empty body', () => Promise.resolve('')],
    ['an unreadable body', () => Promise.reject(new Error('stream'))],
  ])('falls back to the status text for %s', async (_, text) => {
    fetchMock.mockResolvedValue({ ...reply(500), text });
    const error = await apiFetch('/x').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ name: 'ApiError', status: 500, message: 'Status text' });
  });
});

describe('endpoints', () => {
  const body = (value: object) => JSON.stringify(value);

  it.each<[string, () => unknown, string, string | undefined, string | undefined]>([
    ['login', () => auth.login('u', 'p'), '/auth/login', 'POST', body({ username: 'u', password: 'p' })],
    ['verifyTotp', () => auth.verifyTotp('t', '123456'), '/auth/totp/verify', 'POST', body({ preAuthToken: 't', totpCode: '123456' })],
    ['checkSession', () => auth.checkSession(), '/session/check', undefined, undefined],
    ['logout', () => auth.logout(), '/session/logout', 'POST', undefined],
    ['getCreditMonth', () => credits.getCreditMonth(2026, 5), '/credits?year=2026&month=5', undefined, undefined],
    ['saveCreditDay', () => credits.saveCreditDay('2026-05-01', 3, false), '/credits/2026-05-01', 'PUT', body({ monthTotal: 3, didNotWork: false })],
    ['getEntries', () => entries.getEntries(2026, 5), '/entry?year=2026&month=5', undefined, undefined],
    ['getEntry', () => entries.getEntry('2026-05-01'), '/entry/2026-05-01', undefined, undefined],
    ['createEntry', () => entries.createEntry('2026-05-01', 'c', 'PTO'), '/entry', 'POST', body({ date: '2026-05-01', content: 'c', dayType: 'PTO' })],
    ['deleteEntry', () => entries.deleteEntry('2026-05-01'), '/entry/2026-05-01', 'DELETE', undefined],
    ['getHeatMap', () => getHeatMap('2026-05-01'), '/heatmap?today=2026-05-01', undefined, undefined],
    ['getTodos', () => todos.getTodos('2026-05-01'), '/todos?date=2026-05-01', undefined, undefined],
    ['createTodo', () => todos.createTodo('2026-05-01', 'c', 'p'), '/todos', 'POST', body({ entryDate: '2026-05-01', content: 'c', parentId: 'p' })],
    ['updateTodo', () => todos.updateTodo('1', { completed: true }), '/todos/1', 'PUT', body({ completed: true })],
    ['deleteTodo', () => todos.deleteTodo('1'), '/todos/1', 'DELETE', undefined],
    ['reorderTodos', () => todos.reorderTodos(['1']), '/todos/reorder', 'PUT', body({ ids: ['1'] })],
    ['getTodoSummary', () => todos.getTodoSummary(2026, 5), '/todos/summary?year=2026&month=5', undefined, undefined],
  ])('%s calls the right request', async (_, call, path, method, sent) => {
    await call();
    const [url, options] = fetchMock.mock.calls[0];
    expect(new URL(url).pathname + new URL(url).search).toBe(path);
    expect(options.method).toBe(method);
    expect(options.body).toBe(sent);
  });
});

describe('API address', () => {
  it.each([
    ['uses VITE_API_URL', 'https://api.example', 'https://api.example/x'],
    ['defaults to the local backend', undefined, 'http://localhost:5554/x'],
  ])('%s', async (_, configured, url) => {
    vi.stubEnv('VITE_API_URL', configured);
    vi.resetModules();
    const client = await import('./client');
    await client.apiFetch('/x');
    expect(fetchMock.mock.calls[0][0]).toBe(url);
    vi.unstubAllEnvs();
  });
});
