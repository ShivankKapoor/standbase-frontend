// Parent/child todo rules. The list stays flat and ordered by position, as the API returns it;
// these mirror what the backend does so optimistic updates match the saved result.
import type { Todo } from '../types';

export interface TodoGroup {
  todo: Todo;
  children: Todo[];
}

export function groupTodos(todos: Todo[]): TodoGroup[] {
  return todos
    .filter((t) => !t.parentId)
    .map((todo) => ({ todo, children: todos.filter((t) => t.parentId === todo.id) }));
}

/** Cancelled itself, or a child of a cancelled parent. */
export function isEffectivelyCancelled(todo: Todo, todos: Todo[]): boolean {
  return todo.cancelled || todos.some((t) => t.id === todo.parentId && t.cancelled);
}

export function allDone(todos: Todo[]): boolean {
  return todos.every((t) => t.completed || isEffectivelyCancelled(t, todos));
}

/** Completed and total counts, leaving out cancelled tasks. */
export function progress(items: Todo[], all: Todo[] = items) {
  const active = items.filter((t) => !isEffectivelyCancelled(t, all));
  return { done: active.filter((t) => t.completed).length, total: active.length };
}

/** Completing a parent also completes its children, except cancelled ones. */
export function setCompleted(todos: Todo[], id: string, completed: boolean): Todo[] {
  return todos.map((t) => {
    if (t.id === id) return { ...t, completed };
    if (completed && t.parentId === id && !t.cancelled) return { ...t, completed };
    return t;
  });
}

/** A todo together with its children. */
export function withChildren(todos: Todo[], id: string): Todo[] {
  return todos.filter((t) => t.id === id || t.parentId === id);
}

export function byPosition(todos: Todo[]): Todo[] {
  return [...todos].sort((a, b) => a.position - b.position);
}

/** Swap in newer versions of some todos, leaving the rest of the list alone. */
export function mergeTodos(todos: Todo[], updates: Todo[]): Todo[] {
  const byId = new Map(updates.map((t) => [t.id, t]));
  return byPosition(todos.map((t) => byId.get(t.id) ?? t));
}

/**
 * The sibling group in its new order after dragging `activeId` onto `overId`,
 * or null if nothing should change (including drops outside the group).
 */
export function reorderGroup(todos: Todo[], activeId: string, overId: string): Todo[] | null {
  const active = todos.find((t) => t.id === activeId);
  if (!active || activeId === overId) return null;
  const group = todos.filter((t) => t.parentId === active.parentId);
  const from = group.findIndex((t) => t.id === activeId);
  const to = group.findIndex((t) => t.id === overId);
  if (to < 0) return null;
  const next = [...group];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
