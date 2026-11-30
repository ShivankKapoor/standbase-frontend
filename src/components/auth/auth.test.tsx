import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/auth';
import { ApiError } from '../../api/client';
import App from '../../App';
import { renderAt } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }));
vi.mock('../../pages/DashboardPage', () => ({ DashboardPage: () => <p>dashboard</p> }));
vi.mock('../../pages/EntryEditorPage', () => ({ EntryEditorPage: () => <p>editor</p> }));
vi.mock('../../pages/TodoEditorPage', () => ({ TodoEditorPage: () => <p>todo page</p> }));
vi.mock('../../pages/PresentEntryPage', () => ({ PresentEntryPage: () => <p>present</p> }));
vi.mock('../../pages/StatsPage', () => ({ StatsPage: () => <p>stats</p> }));

const at = (entry: string) => renderAt(<App />, { entry });
const path = () => screen.getByTestId('location').textContent;
const box = (n: number) => document.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')[n];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.checkSession).mockResolvedValue({ status: 'ok', userName: 'sAM' });
});

async function signIn(user: ReturnType<typeof at>['user']) {
  await user.type(screen.getByLabelText('Username'), 'sam');
  await user.type(screen.getByLabelText('Password'), 'secret');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('routing', () => {
  it.each([
    ['/', 'dashboard'], ['/entry/2026-05-01', 'editor'], ['/entry/2026-05-01/present', 'present'],
    ['/stats', 'stats'], ['/todos/2026-05-01', 'todo page'], ['/nowhere', 'dashboard'],
  ])('shows %s when signed in', async (entry, text) => {
    localStorage.setItem('session_token', 't');
    at(entry);
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('sends signed-out visitors to the login page', async () => {
    at('/stats');
    await waitFor(() => expect(path()).toBe('/login'));
  });

  it('signs out when the saved session is rejected', async () => {
    localStorage.setItem('session_token', 'stale');
    vi.mocked(api.checkSession).mockRejectedValue(new Error('401'));
    at('/stats');
    await waitFor(() => expect(path()).toBe('/login'));
    expect(localStorage.getItem('session_token')).toBeNull();
  });
});

describe('login', () => {
  it('signs in with a password', async () => {
    vi.mocked(api.login).mockResolvedValue({ status: 'ok', sessionToken: 'tok' });
    const { user } = at('/login');
    await signIn(user);

    expect(await screen.findByText('dashboard')).toBeTruthy();
    expect(localStorage.getItem('session_token')).toBe('tok');
    expect(localStorage.getItem('username')).toBe('sAM');
  });

  it('can reveal and hide the password', async () => {
    const { user } = at('/login');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('text');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('password');
  });

  it.each([
    [new ApiError(401, ''), 'Invalid username or password'],
    [new ApiError(500, ''), 'Something went wrong'],
    [new Error('offline'), 'Something went wrong'],
  ])('explains a failed sign-in (%s)', async (error, message) => {
    vi.mocked(api.login).mockRejectedValue(error);
    const { user } = at('/login');
    await signIn(user);
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('stays put if the reply carries no token', async () => {
    vi.mocked(api.login).mockResolvedValue({ status: 'ok' });
    const { user } = at('/login');
    await signIn(user);
    expect(path()).toBe('/login');
  });
});

describe('two-factor code', () => {
  async function start() {
    vi.mocked(api.login).mockResolvedValue({ status: 'totp_required', preAuthToken: 'pre' });
    const view = at('/login');
    await signIn(view.user);
    await screen.findByText('Enter your authenticator code');
    return view;
  }
  const values = () => [0, 1, 2, 3, 4, 5].map((i) => box(i).value).join('');

  it('survives a reload and can go back', async () => {
    sessionStorage.setItem('pre_auth_token', 'pre');
    const { user } = at('/login');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(sessionStorage.getItem('pre_auth_token')).toBeNull();
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('moves between boxes while typing, deleting and using arrows', async () => {
    const { user } = await start();
    expect(document.activeElement).toBe(box(0));
    await user.keyboard('12x');
    expect(values()).toBe('12');
    expect(document.activeElement).toBe(box(2));

    await user.keyboard('{Backspace}');
    expect(values()).toBe('1');
    expect(document.activeElement).toBe(box(1));

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toBe(box(0));
    await user.keyboard('{Backspace}{Backspace}');
    expect(values()).toBe('');
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(box(1));

    act(() => box(5).focus());
    await user.keyboard('{ArrowRight}9{Tab}');
    expect(box(5).value).toBe('9');
  });

  it('accepts a pasted code and ignores text without digits', async () => {
    const { user } = await start();
    await user.paste('abc');
    expect(values()).toBe('');
    await user.paste('12 3');
    expect(values()).toBe('123');
    expect(document.activeElement).toBe(box(3));
    act(() => box(0).focus());
    await user.paste('9876543');
    expect(values()).toBe('987654');
    expect(document.activeElement).toBe(box(5));
  });

  it('signs in with a correct code', async () => {
    vi.mocked(api.verifyTotp).mockResolvedValue({ status: 'ok', sessionToken: 'tok' });
    const { user } = await start();
    await user.paste('123456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('dashboard')).toBeTruthy();
    expect(api.verifyTotp).toHaveBeenCalledWith('pre', '123456');
  });

  it('ignores an incomplete code and a reply without a token', async () => {
    vi.mocked(api.verifyTotp).mockResolvedValue({ status: 'ok' });
    const { user } = await start();
    fireEvent.submit(box(0).closest('form')!);
    expect(api.verifyTotp).not.toHaveBeenCalled();
    await user.paste('123456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(path()).toBe('/login');
  });

  it.each([
    [new ApiError(401, ''), 'Invalid 2FA code — please try again'],
    [new Error('offline'), 'Something went wrong'],
  ])('returns to the password step after a failure (%s)', async (error, message) => {
    vi.mocked(api.verifyTotp).mockRejectedValue(error);
    const { user } = await start();
    await user.paste('123456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(screen.getByLabelText('Username')).toBeTruthy();
  });
});
