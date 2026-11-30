import { useCallback, useEffect, useState } from 'react';
import {
  getTodos,
  createTodo as apiCreate,
  updateTodo as apiUpdate,
  deleteTodo as apiDelete,
  reorderTodos as apiReorder,
} from '../api/todos';
import { byPosition, mergeTodos, setCompleted, withChildren } from '../lib/todos';
import type { Todo } from '../types';

export function useTodos(date: string | null) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loading, setLoading] = useState(false);
  // Which date the current `todos` belong to, so callers can tell stale data from fresh.
  const [fetchedDate, setFetchedDate] = useState<string | null>(null);
  const fetched = date !== null && fetchedDate === date;

  useEffect(() => {
    if (!date) {
      setTodos([]);
      setFetchedDate(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getTodos(date)
      .then((data) => {
        if (!cancelled) { setTodos(data); setFetchedDate(date); }
      })
      .catch(() => {
        if (!cancelled) { setTodos([]); setFetchedDate(date); }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [date]);

  const addTodo = useCallback(async (content: string, parentId?: string) => {
    if (!date) return;
    const todo = await apiCreate(date, content, parentId);
    setTodos((prev) => [...prev, todo]);
  }, [date]);

  const toggleTodo = useCallback(async (id: string, completed: boolean) => {
    // Previous versions of everything the toggle touches, which may include children.
    let snapshot: Todo[] = [];
    setTodos((prev) => {
      const next = setCompleted(prev, id, completed);
      snapshot = prev.filter((t, i) => t !== next[i]);
      return next;
    });
    try {
      await apiUpdate(id, { completed });
    } catch {
      setTodos((prev) => mergeTodos(prev, snapshot));
    }
  }, []);

  const cancelTodo = useCallback(async (id: string, cancelled: boolean) => {
    setTodos((prev) => prev.map((t) => t.id === id ? { ...t, cancelled } : t));
    try {
      await apiUpdate(id, { cancelled });
    } catch {
      setTodos((prev) => prev.map((t) => t.id === id ? { ...t, cancelled: !cancelled } : t));
    }
  }, []);

  // Takes a todo and its children out of the list, putting them back if the request fails.
  const takeOut = useCallback(async (id: string, request: () => Promise<unknown>) => {
    let removed: Todo[] = [];
    setTodos((prev) => {
      removed = withChildren(prev, id);
      return prev.filter((t) => !removed.includes(t));
    });
    try {
      await request();
    } catch {
      setTodos((prev) => byPosition([...prev, ...removed]));
    }
  }, []);

  const removeTodo = useCallback((id: string) => takeOut(id, () => apiDelete(id)), [takeOut]);

  // Takes just the reordered sibling group.
  const reorderTodo = useCallback(async (group: Todo[]) => {
    let snapshot: Todo[] = [];
    setTodos((prev) => {
      snapshot = prev.filter((t) => group.some((g) => g.id === t.id));
      return mergeTodos(prev, group.map((t, position) => ({ ...t, position })));
    });
    try {
      const updated = await apiReorder(group.map((t) => t.id));
      setTodos((prev) => mergeTodos(prev, updated));
    } catch {
      setTodos((prev) => mergeTodos(prev, snapshot));
    }
  }, []);

  const editTodo = useCallback(async (id: string, content: string) => {
    let snapshot: string | undefined;
    setTodos((prev) => {
      snapshot = prev.find((t) => t.id === id)?.content;
      return prev.map((t) => t.id === id ? { ...t, content } : t);
    });
    try {
      await apiUpdate(id, { content });
    } catch {
      /* v8 ignore next -- @preserve: a todo with this id always left a snapshot */
      setTodos((prev) => prev.map((t) => t.id === id ? { ...t, content: snapshot ?? t.content } : t));
    }
  }, []);

  const moveTodo = useCallback(async (id: string, targetDate: string) => {
    if (targetDate === date) return;
    await takeOut(id, () => apiUpdate(id, { entryDate: targetDate }));
  }, [date, takeOut]);

  return { todos, loading, fetched, addTodo, toggleTodo, cancelTodo, removeTodo, reorderTodo, editTodo, moveTodo };
}
