import { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/entries';
import { ApiError } from '../../api/client';
import * as todosApi from '../../api/todos';
import { renderAt } from '../../test/render';
import { todo } from '../../test/todos';
import { EntryPanel } from './EntryPanel';

vi.mock('../../api/entries');
vi.mock('../../api/todos');
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('./CreditField', () => ({ CreditField: () => null }));

const DATE = '2026-05-26';
const entry = (content: string | null = 'Shipped it', dayType = null) => ({ status: 'ok', date: DATE, content, dayType });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getEntry).mockResolvedValue(entry());
  vi.mocked(todosApi.getTodos).mockResolvedValue([todo('a', { content: 'Task A' })]);
});

const notes = () => screen.getByPlaceholderText('What did you work on?') as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const path = () => screen.getByTestId('location').textContent;

async function setup() {
  const props = {
    onClose: vi.fn(), onSave: vi.fn(), onDelete: vi.fn(), onTodosChange: vi.fn(), onMoveComplete: vi.fn(),
  };
  let show: (date: string) => void = () => {};
  function Harness() {
    const [date, setDate] = useState(DATE);
    show = setDate;
    return <EntryPanel date={date} {...props} />;
  }
  const view = renderAt(<Harness />);
  await screen.findByPlaceholderText('What did you work on?');
  return { ...view, ...props, show: (date: string) => act(async () => show(date)) };
}

describe('EntryPanel', () => {
  it('shows the entry and reports its todos', async () => {
    const { onTodosChange } = await setup();
    expect(screen.getByText('Tuesday')).toBeTruthy();
    expect(notes().value).toBe('Shipped it');
    expect(screen.getByText(/to say/)).toBeTruthy();
    await waitFor(() => expect(onTodosChange).toHaveBeenCalledWith(DATE, [todo('a', { content: 'Task A' })]));
  });

  it('saves edits by button and by Ctrl/Cmd+S', async () => {
    const { user, onSave } = await setup();
    vi.mocked(api.createEntry).mockResolvedValue(entry());
    expect(button('Save').disabled).toBe(true);
    await user.keyboard('{Control>}s{/Control}');
    expect(api.createEntry).not.toHaveBeenCalled();

    await user.type(notes(), '!');
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await user.click(button('Save'));
    expect(onSave).toHaveBeenCalledWith(DATE, null);
    expect(toast.success).toHaveBeenCalledWith('Entry saved');

    await user.type(notes(), '?');
    await user.keyboard('{Meta>}s{/Meta}');
    expect(api.createEntry).toHaveBeenLastCalledWith(DATE, 'Shipped it!?', null);
  });

  it('keeps the edits if saving fails', async () => {
    const { user } = await setup();
    vi.mocked(api.createEntry).mockRejectedValue(new Error('offline'));
    await user.type(notes(), '!');
    await user.click(button('Save'));
    expect(toast.error).toHaveBeenCalledWith('Failed to save entry');
    expect(screen.getByText('Unsaved')).toBeTruthy();
  });

  it('changes the day type', async () => {
    const { user } = await setup();
    vi.mocked(api.createEntry).mockResolvedValue(entry());
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'PTO' }));
    await user.click(button('Save'));
    expect(api.createEntry).toHaveBeenLastCalledWith(DATE, 'Shipped it', 'PTO');

    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'None' }));
    await user.click(button('Save'));
    expect(api.createEntry).toHaveBeenLastCalledWith(DATE, 'Shipped it', null);
  });

  it('applies the template directly when empty and asks before overwriting', async () => {
    vi.mocked(api.getEntry).mockResolvedValue(entry(null));
    const { user } = await setup();
    await user.click(button('Apply Template'));
    expect(notes().value).toContain('What you did yesterday');

    await user.clear(notes());
    await user.type(notes(), 'mine');
    await user.click(button('Apply Template'));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(notes().value).toBe('mine');
    await user.click(button('Apply Template'));
    await user.click(await screen.findByRole('button', { name: 'Overwrite' }));
    expect(notes().value).toContain('Blockers');
  });

  it('closes straight away when clean, and asks when there are edits', async () => {
    const { user, onClose } = await setup();
    await user.click(button('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.type(notes(), '!');
    await user.click(button('Close'));
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(button('Close'));
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('deletes the entry', async () => {
    const { user, onDelete, onClose } = await setup();
    vi.mocked(api.deleteEntry).mockResolvedValue();
    await user.click(button('Delete'));
    expect(onDelete).toHaveBeenCalledWith(DATE);
    expect(onClose).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Entry deleted');
  });

  it('reports a failed delete', async () => {
    const { user, onDelete } = await setup();
    vi.mocked(api.deleteEntry).mockRejectedValue(new Error('offline'));
    await user.click(button('Delete'));
    expect(toast.error).toHaveBeenCalledWith('Failed to delete entry');
    expect(onDelete).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing entry is just empty', new ApiError(404, ''), 0],
    ['another load error is reported', new ApiError(500, ''), 1],
  ])('%s', async (_, error, errors) => {
    vi.mocked(api.getEntry).mockRejectedValue(error);
    await setup();
    expect(notes().value).toBe('');
    expect(button('Delete').disabled).toBe(true);
    expect(toast.error).toHaveBeenCalledTimes(errors);
  });

  it('opens the full editor, presentation and todo views', async () => {
    for (const [name, target] of [
      ['Present', `/entry/${DATE}/present`], ['Open full editor', `/entry/${DATE}`], ['Open full todo view', `/todos/${DATE}`],
    ]) {
      const { user, unmount } = await setup();
      await user.click(button(name));
      expect(path()).toBe(target);
      unmount();
    }
  });

  it('keeps showing the old day while the next one loads', async () => {
    const { show } = await setup();
    let resolve: (value: ReturnType<typeof entry>) => void = () => {};
    vi.mocked(api.getEntry).mockReturnValue(new Promise((r) => { resolve = r; }));
    await show('2026-05-27');
    expect(screen.getByText('Tuesday')).toBeTruthy();
    expect(button('Present').disabled).toBe(true);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(api.createEntry).not.toHaveBeenCalled();
    await act(async () => resolve(entry('Next day')));
    expect(screen.getByText('Wednesday')).toBeTruthy();
  });

  it.each([true, false])('ignores a reply for a day already left (ok=%s)', async (ok) => {
    const { show } = await setup();
    let settle: () => void = () => {};
    vi.mocked(api.getEntry).mockReturnValueOnce(new Promise((resolve, reject) => {
      settle = () => ok ? resolve(entry('stale')) : reject(new ApiError(500, ''));
    }));
    await show('2026-05-27');
    await show('2026-05-28');
    await act(async () => settle());
    await waitFor(() => expect(notes().value).toBe('Shipped it'));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('tells the calendar after moving a todo', async () => {
    const { user, onMoveComplete } = await setup();
    vi.mocked(todosApi.updateTodo).mockResolvedValue(todo('a'));
    fireEvent.contextMenu(await screen.findByText('Task A'));
    await user.click(await screen.findByRole('menuitem', { name: 'Move to next day' }));
    await waitFor(() => expect(onMoveComplete).toHaveBeenCalled());
    expect(within(document.body).queryByText('Task A')).toBeNull();
  });
});
