import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollisionDetection, DragEndEvent } from '@dnd-kit/core';
import { child, todo } from '../../test/todos';
import type { Todo } from '../../types';
import { TodoList } from './TodoList';

// jsdom has no layout, so drags are driven through the handlers given to DndContext.
const dnd = vi.hoisted(() => ({} as { onDragEnd?: unknown; collision?: unknown; closest?: unknown }));
vi.mock('@dnd-kit/core', async (original) => {
  const actual = await original<typeof import('@dnd-kit/core')>();
  return {
    ...actual,
    closestCenter: (args: { droppableContainers: { id: string }[] }) => {
      dnd.closest = args.droppableContainers.map((c) => c.id);
      return [];
    },
    DndContext: (props: React.ComponentProps<typeof actual.DndContext>) => {
      dnd.onDragEnd = props.onDragEnd;
      dnd.collision = props.collisionDetection;
      return <actual.DndContext {...props} />;
    },
  };
});
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

beforeEach(() => vi.mocked(toast.error).mockReset());

const tuesday = '2026-05-26';
const list = [todo('a'), child('a1', 'a'), child('a2', 'a'), todo('b'), child('b1', 'b')];

function setup(todos: Todo[] = list, extra: Partial<React.ComponentProps<typeof TodoList>> = {}) {
  const defaults = {
    todos, loading: false, date: tuesday,
    onAdd: vi.fn(() => Promise.resolve()), onToggle: vi.fn(), onCancel: vi.fn(), onRemove: vi.fn(),
    onEdit: vi.fn(), onReorder: vi.fn(() => Promise.resolve()), onMove: vi.fn(),
  };
  const props = { ...defaults, ...extra };
  const view = render(<TodoList {...props} />);
  // Typed as the mocks; tests that override a handler don't inspect it.
  return { ...(props as typeof defaults), ...view, user: userEvent.setup() };
}

const row = (name: string) => screen.getByText(name, { selector: 'span' }).parentElement!;
const press = (name: string, button: string) =>
  within(row(name)).getByRole('button', { name: button, hidden: true });
const menu = async (name: string) => {
  fireEvent.contextMenu(screen.getByText(name, { selector: 'span' }));
  await screen.findByRole('menu');
};
const sheet = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(press(name, 'Task actions'));
  return screen.findByRole('dialog');
};
const drag = (active: string, over: string | null) =>
  act(() => (dnd.onDragEnd as (e: DragEndEvent) => void)({
    active: { id: active }, over: over ? { id: over } : null,
  } as unknown as DragEndEvent));

describe('TodoList', () => {
  it('shows a skeleton while loading', () => {
    const { container } = setup([], { loading: true });
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });

  it('opens the full view', async () => {
    const onExpand = vi.fn();
    const { user } = setup([], { onExpand });
    await user.click(screen.getByRole('button', { name: 'Open full todo view' }));
    expect(onExpand).toHaveBeenCalled();
  });

  it('adds with the button and ignores blank input', async () => {
    const { user, onAdd } = setup([]);
    const input = screen.getByPlaceholderText('Add a task…');
    await user.type(input, '   {Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    await user.type(input, 'New');
    await user.click(input.nextElementSibling as HTMLElement);
    expect(onAdd).toHaveBeenCalledWith('New');
  });

  it('reports a task or subtask that could not be added', async () => {
    const { user } = setup([todo('a')], { onAdd: () => Promise.reject(new Error('offline')) });
    await user.type(screen.getByPlaceholderText('Add a task…'), 'x{Enter}');
    expect(toast.error).toHaveBeenCalledWith('Failed to add task');
    await user.click(press('a', 'Add subtask'));
    await user.type(screen.getByLabelText('New subtask'), '  {Enter}y{Enter}');
    expect(toast.error).toHaveBeenCalledWith('Failed to add subtask');
    await user.click(screen.getByRole('button', { name: 'Close subtask input' }));
    expect(screen.queryByLabelText('New subtask')).toBeNull();
  });

  it('ticks, cancels and deletes from the row', async () => {
    const { user, onToggle, onCancel, onRemove } = setup([todo('a'), todo('b', { completed: true }), todo('c', { cancelled: true })]);
    await user.click(press('a', 'Mark complete'));
    await user.click(press('b', 'Mark incomplete'));
    await user.click(press('a', 'Cancel task'));
    await user.click(press('c', 'Restore task'));
    await user.click(press('a', 'Delete task'));
    expect(onToggle.mock.calls).toEqual([['a', true], ['b', false]]);
    expect(onCancel.mock.calls).toEqual([['a', true], ['c', false]]);
    expect(onRemove).toHaveBeenCalledWith('a');
  });

  it('edits in place: Enter or leaving saves, Escape and no change do not', async () => {
    const { user, onEdit } = setup([todo('a')]);
    const edit = async () => {
      await user.click(press('a', 'Edit task'));
      return screen.getByDisplayValue('a');
    };
    // The field opens with its text selected, so typing replaces it.
    await edit();
    await user.keyboard('new{Enter}');
    expect(onEdit).toHaveBeenLastCalledWith('a', 'new');
    await edit();
    await user.keyboard('zzz{Escape}');
    await edit();
    await user.keyboard('{Enter}');
    await user.clear(await edit());
    await user.tab();
    expect(onEdit).toHaveBeenCalledTimes(1);
    const input = await edit();
    await user.clear(input);
    await user.type(input, 'later');
    await user.tab();
    expect(onEdit).toHaveBeenLastCalledWith('a', 'later');
  });

  it.each([
    ['2026-05-26', 'Move to previous day', '2026-05-25'],
    ['2026-05-26', 'Move to next day', '2026-05-27'],
    ['2026-05-29', 'Move to next Monday', '2026-06-01'],
    ['2026-05-25', 'Move to previous Friday', '2026-05-22'],
  ])('right-click on %s: %s', async (date, item, target) => {
    const { user, onMove } = setup([todo('a')], { date });
    await menu('a');
    await user.click(screen.getByRole('menuitem', { name: item }));
    expect(onMove).toHaveBeenCalledWith('a', target);
  });

  it('cancels, restores, deletes and adds from the right-click menu', async () => {
    const view = setup([todo('a'), child('a1', 'a'), todo('c', { cancelled: true })]);
    const pick = async (name: string, item: string) => {
      await menu(name);
      await view.user.click(screen.getByRole('menuitem', { name: item }));
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    };
    await pick('a', 'Cancel task');
    await pick('c', 'Restore task');
    await pick('a1', 'Delete task');
    expect(view.onCancel.mock.calls).toEqual([['a', true], ['c', false]]);
    expect(view.onRemove).toHaveBeenCalledWith('a1');
    await pick('a', 'Add subtask');
    expect(screen.getByLabelText('New subtask')).toBeTruthy();
  });

  it('moves to a date picked on the calendar', async () => {
    const { user, onMove } = setup([todo('a', { entryDate: tuesday })]);
    await menu('a');
    await user.click(screen.getByRole('menuitem', { name: 'Move to custom date…' }));
    const dialog = await screen.findByRole('dialog');
    // Clicking the selected day clears it, which must not move anything.
    await user.click(within(dialog).getByRole('button', { name: /May 26th/ }));
    expect(onMove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: /May 28th/ }));
    expect(onMove).toHaveBeenCalledWith('a', '2026-05-28');
  });

  it('can close the date picker without moving', async () => {
    const { user, onMove } = setup([todo('a')]);
    await menu('a');
    await user.click(screen.getByRole('menuitem', { name: 'Move to custom date…' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onMove).not.toHaveBeenCalled();
  });

  it('offers no moves without a date or a move handler', async () => {
    for (const extra of [{ date: undefined }, { onMove: undefined }]) {
      const view = setup([todo('a')], extra);
      await menu('a');
      expect(screen.queryByRole('menuitem', { name: /Move/ })).toBeNull();
      view.unmount();
    }
  });

  it.each([
    ['2026-05-26', 'Move to Mon 25 May', '2026-05-25'],
    ['2026-05-26', 'Move to Wed 27 May', '2026-05-27'],
    ['2026-05-29', 'Move to next Monday', '2026-06-01'],
    ['2026-05-25', 'Move to previous Friday', '2026-05-22'],
  ])('action sheet on %s: %s', async (date, action, target) => {
    const { user, onMove } = setup([todo('a')], { date });
    const dialog = await sheet(user, 'a');
    await user.click(within(dialog).getByRole('button', { name: action }));
    expect(onMove).toHaveBeenCalledWith('a', target);
  });

  it('edits, cancels, deletes and picks a date from the action sheet', async () => {
    const view = setup([todo('a')]);
    const pick = async (action: string) => {
      const dialog = await sheet(view.user, 'a');
      await view.user.click(within(dialog).getByRole('button', { name: action }));
    };
    const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await pick('Cancel task');
    await closed();
    await pick('Delete task');
    await closed();
    expect(view.onCancel).toHaveBeenCalledWith('a', true);
    expect(view.onRemove).toHaveBeenCalledWith('a');
    await pick('Move to custom date…');
    expect(await screen.findByText('Move to date')).toBeTruthy();
    await view.user.keyboard('{Escape}');
    await closed();
    await pick('Edit task');
    expect(await screen.findByDisplayValue('a')).toBeTruthy();
  });

  it('offers to restore a cancelled task, but not its locked subtask', async () => {
    const { user } = setup([todo('a', { cancelled: true }), child('a1', 'a')]);
    let dialog = await sheet(user, 'a');
    expect(within(dialog).getByRole('button', { name: 'Restore task' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await sheet(user, 'a1');
    expect(within(dialog).queryByRole('button', { name: /Cancel task|Restore task/ })).toBeNull();
    await user.keyboard('{Escape}');
    await menu('a1');
    expect(screen.queryByRole('menuitem', { name: /Cancel task|Restore task/ })).toBeNull();
  });

  it('reorders a sibling group after a drag, and ignores other drops', () => {
    const { onReorder } = setup();
    drag('a2', 'a1');
    drag('a1', 'b1');
    drag('a', null);
    expect(onReorder.mock.calls).toEqual([[[list[2], list[1]]]]);
  });

  it('only lets siblings be drop targets', () => {
    setup();
    (dnd.collision as CollisionDetection)({
      active: { id: 'a1' },
      droppableContainers: list.map(({ id }) => ({ id })),
    } as unknown as Parameters<CollisionDetection>[0]);
    expect(dnd.closest).toEqual(['a1', 'a2']);
  });

  it('adds a subtask from the action sheet', async () => {
    const { user } = setup([todo('a')]);
    const dialog = await sheet(user, 'a');
    await user.click(within(dialog).getByRole('button', { name: 'Add subtask' }));
    expect(await screen.findByLabelText('New subtask')).toBeTruthy();
  });

  it('fades a task while it is being dragged', async () => {
    setup([todo('a'), todo('b')]);
    const item = row('a').closest('li')!;
    // The keyboard sensor reads `code`, which user-event leaves unset for Space.
    fireEvent.keyDown(press('a', 'Drag to reorder'), { key: ' ', code: 'Space' });
    await waitFor(() => expect(item.style.opacity).toBe('0.4'));
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
  });
});
