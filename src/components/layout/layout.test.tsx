import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/auth';
import { useAuthContext } from '../../context/AuthContext';
import { setViewport } from '../../test/browser';
import { renderAt } from '../../test/render';
import { Header } from './Header';
import { ThemeToggle } from './ThemeToggle';

vi.mock('../../api/auth');
const path = () => screen.getByTestId('location').textContent;

beforeEach(() => {
  vi.resetAllMocks();
  setViewport({ mobile: false });
  vi.mocked(api.checkSession).mockResolvedValue({ status: 'ok', userName: 'sam' });
});

describe('Header', () => {
  it('shows who is signed in, opens stats and signs out', async () => {
    localStorage.setItem('session_token', 't');
    vi.mocked(api.logout).mockResolvedValue();
    const { user } = renderAt(<Header />);
    expect(await screen.findByText('Sam')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Statistics' }));
    expect(path()).toBe('/stats');

    await user.click(screen.getByRole('button', { name: 'Logout Sam' }));
    await waitFor(() => expect(path()).toBe('/login'));
    expect(localStorage.getItem('session_token')).toBeNull();
  });

  it('still signs out locally if the server call fails', async () => {
    vi.mocked(api.logout).mockRejectedValue(new Error('offline'));
    const { user } = renderAt(<Header />);
    await user.click(screen.getByRole('button', { name: 'Logout' }));
    await waitFor(() => expect(path()).toBe('/login'));
  });
});

describe('useAuthContext', () => {
  it('must be used inside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Orphan = () => { useAuthContext(); return null; };
    expect(() => render(<Orphan />)).toThrow('useAuthContext must be used within AuthProvider');
  });
});

describe('ThemeToggle', () => {
  const isDark = () => document.documentElement.classList.contains('dark');

  it.each([[true, true], [false, false]])('follows the system setting (dark=%s)', (system, expected) => {
    setViewport({ mobile: false, dark: system });
    render(<ThemeToggle />);
    expect(isDark()).toBe(expected);
  });

  it('prefers the stored theme, toggles it and stops spinning', async () => {
    localStorage.setItem('theme', 'dark');
    render(<ThemeToggle />);
    expect(isDark()).toBe(true);

    const button = screen.getByRole('button', { name: 'Toggle theme' });
    await userEvent.click(button);
    expect(isDark()).toBe(false);
    expect(localStorage.getItem('theme')).toBe('light');

    const icon = button.querySelector('svg')!;
    expect(icon.getAttribute('class')).toContain('animate-theme-spin');
    // jsdom has no AnimationEvent, so React listens for the prefixed name.
    fireEvent(icon, new Event('webkitAnimationEnd', { bubbles: true }));
    expect(button.querySelector('svg')!.getAttribute('class')).not.toContain('animate-theme-spin');
  });
});
