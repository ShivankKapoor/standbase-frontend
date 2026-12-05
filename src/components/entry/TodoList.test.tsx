import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodoList } from './TodoList';
import { child, todo } from '../../test/todos';
import type { Todo } from '../../types';

afterEach(cleanup);

function renderList(todos: Todo[]) {
  const handlers = {
    onAdd: vi.fn(() => Promise.resolve()),
    onToggle: vi.fn(),
    onCancel: vi.fn(),
    onRemove: vi.fn(),
    onEdit: vi.fn(),
    onReorder: vi.fn(() => Promise.resolve()),
    onMove: vi.fn(),
  };
  render(<TodoList todos={todos} loading={false} date="2026-05-26" {...handlers} />);
  return { ...handlers, user: userEvent.setup() };
}

const release = [
  todo('a', { content: 'Release' }),
  child('a1', 'a', { content: 'Changelog', completed: true }),
  child('a2', 'a', { content: 'Tests' }),
];

describe('TodoList subtasks', () => {
  it('nests subtasks under their parent and shows progress', () => {
    renderList(release);
    const subtasks = screen.getByRole('list', { name: 'Subtasks of Release' });

    expect(within(subtasks).getByText('Changelog')).toBeTruthy();
    expect(within(subtasks).getByText('Tests')).toBeTruthy();
    expect(screen.getByLabelText('1 of 2 subtasks done')).toBeTruthy();
  });

  it('offers "Add subtask" on parents only', () => {
    renderList(release);
    expect(screen.getAllByRole('button', { name: 'Add subtask' })).toHaveLength(1);
  });

  it('adds several subtasks in a row and closes on Escape', async () => {
    const { user, onAdd } = renderList(release);
    await user.click(screen.getByRole('button', { name: 'Add subtask' }));
    const input = screen.getByRole('textbox', { name: 'New subtask' });
    await waitFor(() => expect(document.activeElement).toBe(input));

    await user.type(input, 'Tag{Enter}Announce{Enter}');
    expect(onAdd.mock.calls).toEqual([['Tag', 'a'], ['Announce', 'a']]);

    await user.type(input, '{Escape}');
    expect(screen.queryByRole('textbox', { name: 'New subtask' })).toBeNull();
  });

  it('adds a top-level task without a parent', async () => {
    const { user, onAdd } = renderList(release);
    await user.type(screen.getByPlaceholderText('Add a task…'), 'Reply{Enter}');
    expect(onAdd.mock.calls).toEqual([['Reply']]);
  });

  it('locks the subtasks of a cancelled parent', () => {
    renderList([todo('a', { cancelled: true }), child('a1', 'a')]);
    const subtasks = screen.getByRole('list', { name: 'Subtasks of a' });

    expect(within(subtasks).getByRole('button', { name: 'Mark complete' }).hasAttribute('disabled')).toBe(true);
    expect(within(subtasks).getByRole('button', { name: 'Cancel task' }).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Add subtask' })).toBeNull();
  });

  it('does not offer to move a subtask', async () => {
    const { user } = renderList(release);
    const subtasks = screen.getByRole('list', { name: 'Subtasks of Release' });

    await user.click(within(subtasks).getAllByRole('button', { name: 'Task actions', hidden: true })[0]);

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Delete task')).toBeTruthy();
    expect(within(sheet).queryByText(/^Move to/)).toBeNull();
    expect(within(sheet).queryByText('Add subtask')).toBeNull();
  });
});
