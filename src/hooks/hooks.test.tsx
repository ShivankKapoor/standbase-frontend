import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as entriesApi from '../api/entries';
import * as heatApi from '../api/heatmap';
import * as todosApi from '../api/todos';
import { setViewport } from '../test/browser';
import { todo } from '../test/todos';
import { useCalendarData } from './useCalendarData';
import { useEntries } from './useEntries';
import { useHeatMap } from './useHeatMap';
import { useIsMobile } from './useIsMobile';
import { useTodoSummary } from './useTodoSummary';

vi.mock('../api/entries');
vi.mock('../api/heatmap');
vi.mock('../api/todos');

const list = (entries: { date: string; dayType: null }[]) => ({ status: 'ok', entries });
const fail = () => Promise.reject(new Error('offline'));
const done = [todo('a', { completed: true })];

describe('useEntries', () => {
  it('loads, updates, adds and removes entries', async () => {
    vi.mocked(entriesApi.getEntries).mockResolvedValue(list([{ date: 'a', dayType: null }, { date: 'z', dayType: null }]));
    const { result } = renderHook(() => useEntries(2026, 5));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));

    act(() => result.current.updateEntry('a', 'PTO'));
    act(() => result.current.updateEntry('b', 'MISSED'));
    act(() => result.current.removeEntry('z'));

    expect(result.current.entries).toEqual([{ date: 'a', dayType: 'PTO' }, { date: 'b', dayType: 'MISSED' }]);
  });

  it('reports a failed load', async () => {
    vi.mocked(entriesApi.getEntries).mockImplementation(fail);
    const { result } = renderHook(() => useEntries(2026, 5));
    await waitFor(() => expect(result.current.error).toBe('Failed to load entries'));
    expect(result.current.loading).toBe(false);
  });
});

describe('useHeatMap', () => {
  const today = new Date(2026, 4, 27);

  it('loads entries and the average', async () => {
    vi.mocked(heatApi.getHeatMap).mockResolvedValue({ status: 'ok', average: 7, entries: [] });
    const { result } = renderHook(() => useHeatMap(today));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.average).toBe(7);
    expect(heatApi.getHeatMap).toHaveBeenCalledWith('2026-05-27');
  });

  it('reports a failed load', async () => {
    vi.mocked(heatApi.getHeatMap).mockImplementation(fail);
    const { result } = renderHook(() => useHeatMap(today));
    await waitFor(() => expect(result.current.error).toBe('Failed to load heatmap data'));
  });
});

describe('useIsMobile', () => {
  it('follows the viewport', () => {
    const change = setViewport({ mobile: true });
    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);
    act(() => change(false));
    expect(result.current).toBe(false);
    unmount();
  });
});

describe('useCalendarData', () => {
  function mockMonth() {
    vi.mocked(entriesApi.getEntries).mockReset().mockResolvedValue(list([{ date: '2026-05-01', dayType: null }]));
    vi.mocked(todosApi.getTodoSummary).mockReset().mockResolvedValue([{ date: '2026-05-02', allCompleted: false }]);
  }

  it('loads each month once and replaces only that month', async () => {
    mockMonth();
    const { result } = renderHook(() => useCalendarData());
    act(() => result.current.updateEntry('2026-04-01', 'PTO'));
    act(() => result.current.ensureMonth(2026, 5));
    act(() => result.current.ensureMonth(2026, 5));

    await waitFor(() => expect(result.current.todoSummary).toEqual({ '2026-05-02': false }));
    expect(result.current.entryMap).toEqual({ '2026-04-01': 'PTO', '2026-05-01': null });
    expect(entriesApi.getEntries).toHaveBeenCalledTimes(1);

    act(() => result.current.removeEntry('2026-04-01'));
    expect(result.current.entryMap).toEqual({ '2026-05-01': null });
  });

  it('waits before retrying a failed month', async () => {
    mockMonth();
    vi.mocked(entriesApi.getEntries).mockImplementationOnce(fail);
    vi.mocked(todosApi.getTodoSummary).mockImplementationOnce(fail);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const { result } = renderHook(() => useCalendarData());

    await act(async () => result.current.ensureMonth(2026, 5));
    await act(async () => result.current.ensureMonth(2026, 5));
    expect(entriesApi.getEntries).toHaveBeenCalledTimes(1);

    now.mockReturnValue(20_000);
    await act(async () => result.current.ensureMonth(2026, 5));
    expect(entriesApi.getEntries).toHaveBeenCalledTimes(2);
  });

  it('keeps the day dots in step with todos and can refresh them', async () => {
    mockMonth();
    const { result } = renderHook(() => useCalendarData());
    await act(async () => result.current.ensureMonth(2026, 5));

    act(() => result.current.updateTodoSummary('2026-05-09', done));
    expect(result.current.todoSummary['2026-05-09']).toBe(true);
    act(() => result.current.updateTodoSummary('2026-05-09', []));
    expect(result.current.todoSummary).not.toHaveProperty('2026-05-09');

    await act(async () => result.current.refreshTodoSummary());
    expect(todosApi.getTodoSummary).toHaveBeenCalledTimes(2);
  });
});

describe('useTodoSummary', () => {
  it('loads, updates and refreshes the month', async () => {
    vi.mocked(todosApi.getTodoSummary).mockResolvedValue([{ date: 'a', allCompleted: false }]);
    const { result } = renderHook(() => useTodoSummary(2026, 5));
    await waitFor(() => expect(result.current.summaryMap).toEqual({ a: false }));

    act(() => result.current.updateTodoSummary('b', done));
    expect(result.current.summaryMap).toEqual({ a: false, b: true });
    act(() => result.current.updateTodoSummary('b', []));
    expect(result.current.summaryMap).toEqual({ a: false });

    vi.mocked(todosApi.getTodoSummary).mockResolvedValue([{ date: 'c', allCompleted: true }]);
    await act(() => result.current.refresh());
    expect(result.current.summaryMap).toEqual({ c: true });
  });

  it('ignores failures and answers that arrive after leaving', async () => {
    vi.mocked(todosApi.getTodoSummary).mockImplementation(fail);
    const { result, unmount } = renderHook(() => useTodoSummary(2026, 5));
    await act(() => result.current.refresh());
    expect(result.current.summaryMap).toEqual({});
    unmount();

    vi.mocked(todosApi.getTodoSummary).mockResolvedValue([]);
    renderHook(() => useTodoSummary(2026, 6)).unmount();
  });
});
