import { describe, expect, it } from 'vitest';
import { allDone, groupTodos, mergeTodos, progress, reorderGroup, setCompleted, withChildren } from './todos';
import { child, todo } from '../test/todos';

const ids = (list: { id: string }[] | null) => list?.map((t) => t.id);

// The API returns one flat list ordered by position, so groups arrive interleaved.
const list = [
  todo('a'),
  child('a1', 'a'),
  todo('b', { position: 1 }),
  child('a2', 'a', { position: 1 }),
  child('b1', 'b'),
];

describe('groupTodos', () => {
  it('nests children under their parent in list order', () => {
    expect(groupTodos(list).map((g) => [g.todo.id, ids(g.children)])).toEqual([
      ['a', ['a1', 'a2']],
      ['b', ['b1']],
    ]);
  });
});

describe('setCompleted', () => {
  const withCancelled = [...list, child('a3', 'a', { cancelled: true })];
  const completed = (todos: typeof list) => ids(todos.filter((t) => t.completed));

  it('completes open children along with the parent, skipping cancelled ones', () => {
    expect(completed(setCompleted(withCancelled, 'a', true))).toEqual(['a', 'a1', 'a2']);
  });

  it('never completes a parent from its children', () => {
    const next = setCompleted(setCompleted(list, 'a1', true), 'a2', true);
    expect(completed(next)).toEqual(['a1', 'a2']);
  });

  it('leaves children ticked when the parent is unticked', () => {
    const next = setCompleted(setCompleted(list, 'a', true), 'a', false);
    expect(completed(next)).toEqual(['a1', 'a2']);
  });
});

describe('cancelled parents', () => {
  const cancelled = [todo('a', { cancelled: true }), child('a1', 'a')];

  it('counts their children as done', () => {
    expect(allDone(cancelled)).toBe(true);
    expect(allDone(list)).toBe(false);
  });

  it('leaves them and their children out of progress', () => {
    expect(progress([...cancelled, todo('b', { completed: true })])).toEqual({ done: 1, total: 1 });
  });
});

describe('moving and merging', () => {
  it('takes children with their parent', () => {
    expect(ids(withChildren(list, 'a'))).toEqual(['a', 'a1', 'a2']);
  });

  it('merges updates without dropping other todos', () => {
    const next = mergeTodos(list, [child('a2', 'a', { position: 0 }), child('a1', 'a', { position: 1 })]);
    expect(next).toHaveLength(list.length);
    expect(ids(groupTodos(next)[0].children)).toEqual(['a2', 'a1']);
  });
});

describe('reorderGroup', () => {
  it('reorders top-level tasks only among themselves', () => {
    expect(ids(reorderGroup(list, 'b', 'a'))).toEqual(['b', 'a']);
  });

  it('reorders subtasks only within their parent', () => {
    expect(ids(reorderGroup(list, 'a2', 'a1'))).toEqual(['a2', 'a1']);
  });

  it.each([
    ['another parent\'s subtask', 'a1', 'b1'],
    ['a top-level task', 'a1', 'b'],
    ['itself', 'a1', 'a1'],
  ])('ignores a drop onto %s', (_, active, over) => {
    expect(reorderGroup(list, active, over)).toBeNull();
  });
});
