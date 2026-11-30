import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../api/auth';
import * as credits from '../../api/credits';
import * as heat from '../../api/heatmap';
import { StatsPage } from '../../pages/StatsPage';
import { renderAt } from '../../test/render';
import type { CreditMonth } from '../../types';
import { CreditUsageCard } from './CreditUsageCard';
import { HeatmapCalendar } from './HeatmapCalendar';
import { StreakCard } from './StreakCard';

vi.mock('../../api/auth');
vi.mock('../../api/credits');
vi.mock('../../api/heatmap');

const today = new Date(2026, 4, 27, 12);
const month: CreditMonth = {
  used: 30,
  workedDays: 2,
  average: 15,
  days: [
    { date: '2026-05-01', monthTotal: 10, didNotWork: false, used: 10 },
    { date: '2026-05-02', monthTotal: null, didNotWork: true, used: null },
    { date: '2026-05-04', monthTotal: 30, didNotWork: false, used: 20 },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(today);
});

describe('StreakCard', () => {
  it('uses the singular for one day', () => {
    render(<StreakCard currentStreak={1} longestStreak={2} />);
    expect(screen.getByText('1 day')).toBeTruthy();
    expect(screen.getByText('2 days')).toBeTruthy();
  });
});

describe('CreditUsageCard', () => {
  it('shows totals, a daily chart and a table', async () => {
    vi.mocked(credits.getCreditMonth).mockResolvedValue(month);
    render(<CreditUsageCard today={today} />);
    expect(await screen.findByText('Days worked')).toBeTruthy();

    const bar = screen.getByRole('button', { name: 'Fri, May 1 · 10 used' });
    fireEvent.mouseEnter(bar);
    expect(screen.getByText('Fri, May 1 · 10 used', { selector: 'p' })).toBeTruthy();
    fireEvent.mouseLeave(bar.parentElement!);
    expect(screen.getByText('Hover or tap a day to see its usage')).toBeTruthy();
    fireEvent.focus(screen.getByRole('button', { name: 'Sun, May 3 · no total logged' }));
    expect(screen.getByText('Sun, May 3 · no total logged', { selector: 'p' })).toBeTruthy();
    fireEvent.click(bar);
    expect(screen.getByText('Fri, May 1 · 10 used', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: "Didn't work" })).toBeTruthy();
  });

  it('copes with no average and no usage', async () => {
    vi.mocked(credits.getCreditMonth).mockResolvedValue({
      used: 0, workedDays: 0, average: null,
      days: [{ date: '2026-05-01', monthTotal: 0, didNotWork: false, used: null }],
    });
    render(<CreditUsageCard today={today} />);
    expect(await screen.findByText('Days worked')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(1);
  });

  it('moves between months but not past the current one', async () => {
    vi.mocked(credits.getCreditMonth).mockResolvedValue({ ...month, days: [] });
    render(<CreditUsageCard today={today} />);
    expect(await screen.findByText('No credit totals logged this month')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next month' }).hasAttribute('disabled')).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('April 2026')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('May 2026')).toBeTruthy();
  });

  it('reports a failed load', async () => {
    vi.mocked(credits.getCreditMonth).mockRejectedValue(new Error('offline'));
    render(<CreditUsageCard today={today} />);
    expect(await screen.findByText('Failed to load credit data')).toBeTruthy();
  });

  it.each([true, false])('ignores a reply that arrives after leaving (ok=%s)', async (ok) => {
    vi.mocked(credits.getCreditMonth).mockImplementation(() => ok ? Promise.resolve(month) : Promise.reject(new Error('x')));
    render(<CreditUsageCard today={today} />).unmount();
    await act(async () => {});
    expect(screen.queryByText('Days worked')).toBeNull();
  });
});

describe('HeatmapCalendar', () => {
  const entries = [
    { entryDate: '2026-05-26', wordCount: 1, dayType: null },
    { entryDate: '2026-05-27', wordCount: 9, dayType: 'PTO' as const },
  ];

  it('describes a tapped day', () => {
    const { container } = render(<HeatmapCalendar entries={entries} />);
    const cells = container.querySelectorAll('.group.relative');
    const tap = (date: RegExp) => fireEvent.click(Array.from(cells).find((c) => date.test(c.textContent!))!);
    const summary = () => container.querySelector('p')!.textContent;

    expect(summary()).toBe('Tap a day to see its word count');
    fireEvent.click(cells[0]); // a padding cell
    expect(summary()).toBe('Tap a day to see its word count');
    tap(/May 26/);
    expect(summary()).toBe('Tuesday, May 26, 2026 · 1 word');
    tap(/May 27/);
    expect(summary()).toBe('Wednesday, May 27, 2026 · 9 words · PTO');
  });

  it('sizes cells to the width of its container, within limits', () => {
    let resize: (width: number) => void = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
        resize = (width) => callback([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect() {}
    });
    const { container } = render(<HeatmapCalendar entries={entries} />);
    const width = () => container.querySelector<HTMLElement>('.group.relative')!.style.width;

    act(() => resize(5000));
    expect(width()).toBe('20px');
    act(() => resize(100));
    expect(width()).toBe('10px');
  });
});

describe('StatsPage', () => {
  beforeEach(() => {
    vi.mocked(auth.checkSession).mockResolvedValue({ status: 'ok', userName: 'sam' });
    vi.mocked(credits.getCreditMonth).mockResolvedValue(month);
  });

  it('shows statistics and goes back', async () => {
    vi.mocked(heat.getHeatMap).mockResolvedValue({
      status: 'ok', average: 12, entries: [{ entryDate: '2026-05-26', wordCount: 1500, dayType: null }],
    });
    const { user } = renderAt(<StatsPage />, { entry: '/stats' });
    expect(await screen.findAllByText('1500 words')).not.toHaveLength(0);
    expect(screen.getByText('May 26, 2026')).toBeTruthy();
    expect(screen.getByText('Tuesday')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back to calendar' }));
    expect(screen.getByTestId('location').textContent).toBe('/');
  });

  it('shows dashes with nothing written', async () => {
    vi.mocked(heat.getHeatMap).mockResolvedValue({ status: 'ok', average: 0, entries: [] });
    renderAt(<StatsPage />);
    expect(await screen.findByText('Longest entry')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('reports a failed load', async () => {
    vi.mocked(heat.getHeatMap).mockRejectedValue(new Error('offline'));
    renderAt(<StatsPage />);
    expect(await screen.findByText('Failed to load heatmap data')).toBeTruthy();
  });
});
