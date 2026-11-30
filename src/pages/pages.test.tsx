import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../api/auth';
import { ApiError } from '../api/client';
import * as api from '../api/entries';
import * as todosApi from '../api/todos';
import { setViewport } from '../test/browser';
import { renderAt } from '../test/render';
import { todo } from '../test/todos';
import type { Todo } from '../types';
import { DashboardPage } from './DashboardPage';
import { EntryEditorPage } from './EntryEditorPage';
import { PresentEntryPage } from './PresentEntryPage';
import { TodoEditorPage } from './TodoEditorPage';

vi.mock('../api/auth');
vi.mock('../api/entries');
vi.mock('../api/todos');
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }));
// The panel and the drawer have their own tests; here they only need to report events.
vi.mock('../components/entry/EntryPanel', () => ({
  EntryPanel: (p: {
    date: string; onClose: () => void; onSave: (d: string, t: string) => void; onDelete: (d: string) => void;
    onTodosChange: (d: string, t: Todo[]) => void; onMoveComplete: () => void;
  }) => (
    <section aria-label={`Panel ${p.date}`}>
      <button onClick={p.onClose}>close panel</button>
      <button onClick={() => p.onSave(p.date, 'PTO')}>save</button>
      <button onClick={() => p.onDelete(p.date)}>remove</button>
      <button onClick={() => p.onTodosChange(p.date, [{ completed: true } as Todo])}>todos</button>
      <button onClick={p.onMoveComplete}>moved</button>
    </section>
  ),
}));
vi.mock('../components/ui/drawer', () => ({
  Drawer: ({ open, onOpenChange, children }: { open: boolean; onOpenChange: (o: boolean) => void; children: React.ReactNode }) => (
    open ? <div role="dialog"><button onClick={() => onOpenChange(true)}>keep open</button><button onClick={() => onOpenChange(false)}>swipe away</button>{children}</div> : null
  ),
  DrawerContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const DATE = '2026-05-26';
const entry = (content: string | null = 'Shipped it') => ({ status: 'ok', date: DATE, content, dayType: null });
const path = () => screen.getByTestId('location').textContent;
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const notes = () => screen.getByPlaceholderText('What did you work on?') as HTMLTextAreaElement;

beforeEach(() => {
  vi.resetAllMocks();
  setViewport({ mobile: false });
  vi.mocked(auth.checkSession).mockResolvedValue({ status: 'ok', userName: 'sam' });
  vi.mocked(api.getEntry).mockResolvedValue(entry());
  vi.mocked(api.getEntries).mockResolvedValue({ status: 'ok', entries: [] });
  vi.mocked(todosApi.getTodos).mockResolvedValue([todo('Task A')]);
  vi.mocked(todosApi.getTodoSummary).mockResolvedValue([]);
});

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 15, 12));
  });
  const heading = () => screen.getByRole('heading').textContent;
  const panel = () => screen.queryByRole('region', { name: /^Panel/ });

  it('pages through months, across year ends, and back to today', async () => {
    const { user } = renderAt(<DashboardPage />);
    await user.click(button('Previous month'));
    expect(heading()).toBe('December 2025');
    await user.click(button('Previous month'));
    expect(heading()).toBe('November 2025');
    await user.click(button('Next month'));
    await user.click(button('Next month'));
    expect(heading()).toBe('January 2026');
    for (let i = 0; i < 12; i++) await user.click(button('Next month'));
    expect(heading()).toBe('January 2027');
    await user.click(button('Today'));
    expect(heading()).toBe('January 2026');
  });

  it('opens a side panel, applies what it reports and closes after the slide', async () => {
    const { user } = renderAt(<DashboardPage />);
    await user.click(button('Day 20'));
    expect(panel()!.getAttribute('aria-label')).toBe('Panel 2026-01-20');

    await user.click(button('save'));
    expect(button('Day 20, has standup')).toBeTruthy();
    await user.click(button('remove'));
    await user.click(button('todos'));
    expect(button('Day 20, tasks done')).toBeTruthy();
    await user.click(button('moved'));
    await waitFor(() => expect(todosApi.getTodoSummary).toHaveBeenCalledTimes(2));

    const aside = panel()!.closest('aside')!;
    fireEvent.transitionEnd(aside);
    expect(panel()).toBeTruthy();
    await user.click(button('close panel'));
    fireEvent.transitionEnd(aside);
    expect(panel()).toBeNull();
  });

  it('uses a scrolling calendar and a drawer on phones', async () => {
    setViewport({ mobile: true });
    const { user } = renderAt(<DashboardPage />);
    const open = () => user.click(screen.getAllByRole('button', { name: 'Day 20' })[0]);
    await open();
    await user.click(button('keep open'));
    expect(panel()).toBeTruthy();
    await user.click(button('swipe away'));
    expect(panel()).toBeNull();
    await open();
    await user.click(button('close panel'));
    expect(panel()).toBeNull();
  });
});

describe('TodoEditorPage', () => {
  it('shows the day\'s todos and goes back', async () => {
    const { user } = renderAt(<TodoEditorPage />, { path: '/todos/:date', entry: `/todos/${DATE}` });
    expect(await screen.findByText('Task A')).toBeTruthy();
    expect(screen.getByRole('heading').textContent).toBe('Tuesday');
    await user.click(button('Back to calendar'));
    expect(path()).toBe('/');
  });

  it('copes with no date', () => {
    renderAt(<TodoEditorPage />);
    expect(screen.getByRole('heading').textContent).toBe('—');
  });
});

describe('EntryEditorPage', () => {
  const open = async (state?: unknown) => {
    const view = renderAt(<EntryEditorPage />, { path: '/entry/:date', entry: { pathname: `/entry/${DATE}`, state } });
    await screen.findByPlaceholderText('What did you work on?');
    return view;
  };

  it('loads, edits and saves by button and shortcut', async () => {
    const { user } = await open();
    vi.mocked(api.createEntry).mockResolvedValue(entry());
    expect(notes().value).toBe('Shipped it');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'x', ctrlKey: true });
    expect(api.createEntry).not.toHaveBeenCalled();

    await user.type(notes(), '!');
    await user.click(button('Save'));
    expect(toast.success).toHaveBeenCalledWith('Entry saved');
    await user.type(notes(), '?');
    await user.keyboard('{Meta>}s{/Meta}');
    expect(api.createEntry).toHaveBeenLastCalledWith(DATE, 'Shipped it!?', null);
  });

  it('changes the day type', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'SUPPORT' }));
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'None' }));
    expect(screen.queryByText('Unsaved')).toBeNull();
  });

  it('starts from an unsaved draft without reloading', async () => {
    await open({ draft: { content: 'draft', dayType: 'PTO' }, saved: { content: 'old', dayType: null } });
    expect(notes().value).toBe('draft');
    expect(screen.getByText('Unsaved')).toBeTruthy();
    expect(api.getEntry).not.toHaveBeenCalled();
  });

  it('treats a draft with no saved copy as saved', async () => {
    await open({ draft: { content: 'draft', dayType: 'PTO' } });
    expect(screen.queryByText('Unsaved')).toBeNull();
  });

  it.each([
    [new ApiError(404, ''), 0],
    [new ApiError(500, ''), 1],
  ])('starts empty after a failed load (%s)', async (error, errors) => {
    vi.mocked(api.getEntry).mockRejectedValue(error);
    await open();
    expect(notes().value).toBe('');
    expect(toast.error).toHaveBeenCalledTimes(errors);
    expect(button('Present').disabled).toBe(true);
  });

  it('applies the template, asking before overwriting', async () => {
    vi.mocked(api.getEntry).mockResolvedValue(entry(null));
    const { user } = await open();
    await user.click(button('Apply Template'));
    expect(notes().value).toContain('Blockers');
    await user.click(button('Apply Template'));
    await user.click(await screen.findByRole('button', { name: 'Overwrite' }));
    expect(notes().value).toContain('Blockers');
  });

  it('asks before leaving with unsaved edits', async () => {
    const { user } = await open();
    await user.type(notes(), '!');
    await user.click(button('Back to calendar'));
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(path()).toBe(`/entry/${DATE}`);
    await user.click(button('Back to calendar'));
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(path()).toBe('/');
  });

  it('leaves at once when clean, and can present', async () => {
    const first = await open();
    await first.user.click(button('Back to calendar'));
    expect(path()).toBe('/');
    first.unmount();
    const second = await open();
    await second.user.click(button('Present'));
    expect(path()).toBe(`/entry/${DATE}/present`);
  });

  it('deletes and returns to the calendar', async () => {
    const { user } = await open();
    vi.mocked(api.deleteEntry).mockResolvedValue();
    await user.click(button('Delete'));
    expect(path()).toBe('/');
    expect(toast.success).toHaveBeenCalledWith('Entry deleted');
  });

  it('reports failed saves and deletes', async () => {
    const { user } = await open();
    vi.mocked(api.createEntry).mockRejectedValue(new Error('offline'));
    vi.mocked(api.deleteEntry).mockRejectedValue(new Error('offline'));
    await user.type(notes(), '!');
    await user.click(button('Save'));
    await user.click(button('Delete'));
    expect(toast.error).toHaveBeenCalledWith('Failed to save entry');
    expect(toast.error).toHaveBeenCalledWith('Failed to delete entry');
  });

  it('does not save or delete without a date', async () => {
    const { user } = renderAt(<EntryEditorPage />, {
      entry: { pathname: '/', state: { draft: { content: 'a', dayType: null }, saved: { content: 'b', dayType: null } } },
    });
    await user.click(button('Save'));
    await user.click(button('Delete'));
    expect(screen.getByRole('heading').textContent).toBe('—');
    expect(api.createEntry).not.toHaveBeenCalled();
    expect(api.deleteEntry).not.toHaveBeenCalled();
  });
});

describe('PresentEntryPage', () => {
  const route = `/entry/${DATE}/present`;
  const open = (state?: unknown) => renderAt(<PresentEntryPage />, {
    path: '/entry/:date/present', entry: { pathname: route, state }, history: ['/before'],
  });
  const size = () => screen.getByText('Hello').style.fontSize;

  it('shows passed-in text and changes its size within limits', async () => {
    const { user } = open({ content: 'Hello' });
    expect(api.getEntry).not.toHaveBeenCalled();
    expect(size()).toBe('2.25rem');
    await user.click(button('Increase text size'));
    await user.keyboard('+=');
    expect(size()).toBe('3rem');
    await user.click(button('Decrease text size'));
    await user.keyboard('-_x');
    expect(size()).toBe('2.25rem');
    for (let i = 0; i < 20; i++) fireEvent.keyDown(window, { key: '-' });
    expect(size()).toBe('1.5rem');
    expect(button('Decrease text size').disabled).toBe(true);
    for (let i = 0; i < 20; i++) fireEvent.keyDown(window, { key: '+' });
    expect(size()).toBe('6rem');
    expect(button('Increase text size').disabled).toBe(true);
  });

  it('remembers the size and font', async () => {
    localStorage.setItem('present_font_size', '3');
    localStorage.setItem('present_dyslexic_font', 'true');
    const { user } = open({ content: 'Hello' });
    expect(size()).toBe('3rem');
    expect(screen.getByText('Hello').style.fontFamily).toContain('OpenDyslexic');
    await user.click(button('Toggle OpenDyslexic font'));
    expect(screen.getByText('Hello').style.fontFamily).toBe('');
    expect(localStorage.getItem('present_dyslexic_font')).toBe('false');
  });

  it.each(['button', 'key'])('exits with the %s', async (how) => {
    const { user } = open({ content: 'Hello' });
    if (how === 'button') await user.click(button('Exit present mode'));
    else await user.keyboard('{Escape}');
    expect(path()).toBe('/before');
  });

  it.each([
    ['loads the entry', () => Promise.resolve(entry()), 'Shipped it'],
    ['shows an empty entry', () => Promise.resolve(entry(null)), 'Nothing to present for this entry.'],
    ['copes with a failed load', () => Promise.reject(new Error('offline')), 'Nothing to present for this entry.'],
  ])('%s', async (_, load, text) => {
    vi.mocked(api.getEntry).mockImplementation(load);
    open();
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('has no heading without a date', () => {
    renderAt(<PresentEntryPage />, { entry: { pathname: '/', state: { content: 'Hello' } } });
    expect(screen.queryByText('Tuesday')).toBeNull();
  });

  it('keeps the screen awake and releases it on exit', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ release }));
    vi.stubGlobal('navigator', { ...navigator, wakeLock: { request } });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const view = open({ content: 'Hello' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(request).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(request).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(release).toHaveBeenCalled();
  });

  it('carries on if the wake lock is refused', async () => {
    const request = vi.fn(() => Promise.reject(new Error('denied')));
    vi.stubGlobal('navigator', { ...navigator, wakeLock: { request } });
    const view = open({ content: 'Hello' });
    await act(async () => {});
    view.unmount();
    expect(request).toHaveBeenCalled();
  });
});
