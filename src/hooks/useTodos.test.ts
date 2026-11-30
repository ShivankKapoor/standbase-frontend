import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api/todos';
import { useTodos } from './useTodos';
import { child, todo } from '../test/todos';

vi.mock('../api/todos');

const initial = [
  todo('a'),
  child('a1', 'a'),
  todo('b', { position: 1 }),
  child('a2', 'a', { position: 1 }),
];

async function setup() {
  const hook = renderHook(() => useTodos('2026-05-26'));
  await waitFor(() => expect(hook.result.current.fetched).toBe(true));
  return hook.result;
}

type Result = Awaited<ReturnType<typeof setup>>;
const ids = (result: Result) => result.current.todos.map((t) => t.id);
const completed = (result: Result) => result.current.todos.filter((t) => t.completed).map((t) => t.id);
const fail = () => Promise.reject(new Error('offline'));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getTodos).mockResolvedValue(initial);
});
afterEach(cleanup);

describe('useTodos with subtasks', () => {
  it('creates a subtask under its parent', async () => {
    vi.mocked(api.createTodo).mockResolvedValue(child('a3', 'a', { position: 2 }));
    const result = await setup();

    await act(() => result.current.addTodo('a3', 'a'));

    expect(api.createTodo).toHaveBeenCalledWith('2026-05-26', 'a3', 'a');
    expect(ids(result)).toContain('a3');
  });

  it('ticks the children with the parent', async () => {
    vi.mocked(api.updateTodo).mockResolvedValue(todo('a'));
    const result = await setup();

    await act(() => result.current.toggleTodo('a', true));

    expect(completed(result)).toEqual(['a', 'a1', 'a2']);
  });

  it('restores each child to its own state if ticking the parent fails', async () => {
    vi.mocked(api.getTodos).mockResolvedValue([todo('a'), child('a1', 'a', { completed: true }), child('a2', 'a')]);
    vi.mocked(api.updateTodo).mockImplementation(fail);
    const result = await setup();

    await act(() => result.current.toggleTodo('a', true));

    expect(completed(result)).toEqual(['a1']);
  });

  it.each([
    ['deleting', (r: Result) => r.current.removeTodo('a')],
    ['moving', (r: Result) => r.current.moveTodo('a', '2026-05-27')],
  ])('removes the whole group when %s a parent', async (_, run) => {
    vi.mocked(api.deleteTodo).mockResolvedValue();
    vi.mocked(api.updateTodo).mockResolvedValue(todo('a'));
    const result = await setup();

    await act(() => run(result));

    expect(ids(result)).toEqual(['b']);
  });

  it.each([
    ['deleting', (r: Result) => r.current.removeTodo('a')],
    ['moving', (r: Result) => r.current.moveTodo('a', '2026-05-27')],
  ])('puts the whole group back if %s fails', async (_, run) => {
    vi.mocked(api.deleteTodo).mockImplementation(fail);
    vi.mocked(api.updateTodo).mockImplementation(fail);
    const result = await setup();

    await act(() => run(result));

    expect(ids(result).sort()).toEqual(['a', 'a1', 'a2', 'b']);
  });

  it('does nothing when moved to the date it is already on', async () => {
    const result = await setup();

    await act(() => result.current.moveTodo('a', '2026-05-26'));

    expect(api.updateTodo).not.toHaveBeenCalled();
    expect(ids(result)).toHaveLength(4);
  });

  it('keeps other todos when the server returns only the reordered group', async () => {
    vi.mocked(api.reorderTodos).mockResolvedValue([child('a2', 'a'), child('a1', 'a', { position: 1 })]);
    const result = await setup();

    await act(() => result.current.reorderTodo([initial[3], initial[1]]));

    expect(api.reorderTodos).toHaveBeenCalledWith(['a2', 'a1']);
    expect(ids(result)).toHaveLength(4);
    expect(ids(result).indexOf('a2')).toBeLessThan(ids(result).indexOf('a1'));
  });

  it('restores the old order if reordering fails', async () => {
    vi.mocked(api.reorderTodos).mockImplementation(fail);
    const result = await setup();

    await act(() => result.current.reorderTodo([initial[3], initial[1]]));

    expect(ids(result).indexOf('a1')).toBeLessThan(ids(result).indexOf('a2'));
  });
});

describe('useTodos loading and editing', () => {
  it('is empty and does nothing without a date', async () => {
    const { result } = renderHook(() => useTodos(null));
    await act(() => result.current.addTodo('x'));
    expect(result.current.todos).toEqual([]);
    expect(api.getTodos).not.toHaveBeenCalled();
    expect(api.createTodo).not.toHaveBeenCalled();
  });

  it('shows an empty list if loading fails', async () => {
    vi.mocked(api.getTodos).mockImplementation(fail);
    const result = await setup();
    expect(result.current.todos).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it.each([true, false])('ignores a reply for a date already left (ok=%s)', async (ok) => {
    let settle: () => void = () => {};
    vi.mocked(api.getTodos).mockReturnValueOnce(new Promise((resolve, reject) => {
      settle = () => ok ? resolve([todo('stale')]) : reject(new Error('stale'));
    }));
    const hook = renderHook(({ date }) => useTodos(date), { initialProps: { date: '2026-05-25' } });
    hook.rerender({ date: '2026-05-26' });
    await waitFor(() => expect(hook.result.current.fetched).toBe(true));
    await act(async () => settle());
    expect(hook.result.current.todos).toHaveLength(initial.length);
  });

  const find = (result: Result, id: string) => result.current.todos.find((t) => t.id === id)!;

  it.each([[true], [false]])('cancels and edits, undoing if the request fails (ok=%s)', async (ok) => {
    vi.mocked(api.updateTodo).mockImplementation(ok ? () => Promise.resolve(todo('a')) : fail);
    const result = await setup();

    await act(() => result.current.cancelTodo('a', true));
    await act(() => result.current.editTodo('b', 'renamed'));

    expect(find(result, 'a').cancelled).toBe(ok);
    expect(find(result, 'b').content).toBe(ok ? 'renamed' : 'b');
  });

  it('leaves the list alone when undoing an edit to an unknown todo', async () => {
    vi.mocked(api.updateTodo).mockImplementation(fail);
    const result = await setup();
    await act(() => result.current.editTodo('missing', 'x'));
    expect(ids(result)).toHaveLength(initial.length);
  });
});

