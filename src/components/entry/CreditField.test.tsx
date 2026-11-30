import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/credits';
import { ApiError } from '../../api/client';
import type { CreditDay, CreditMonth } from '../../types';
import { CreditField } from './CreditField';

vi.mock('../../api/credits');
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const DATE = '2026-05-05'; // a Tuesday
const day = (date: string, monthTotal: number | null, extra: Partial<CreditDay> = {}): CreditDay =>
  ({ date, monthTotal, didNotWork: false, used: null, ...extra });
const month = (...days: CreditDay[]): CreditMonth => ({ used: 0, workedDays: 0, average: null, days });

beforeEach(() => vi.resetAllMocks());

const input = () => screen.getByLabelText('AI credits (month to date)') as HTMLInputElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

async function setup(data = month(day('2026-05-04', 10)), date = DATE) {
  vi.mocked(api.getCreditMonth).mockResolvedValue(data);
  const view = render(<CreditField date={date} />);
  await waitFor(() => expect(input().disabled).toBe(data.days.some((d) => d.date === date && d.didNotWork)));
  return { ...view, user: userEvent.setup() };
}

describe('CreditField', () => {
  it('steps from the previous total, never below zero', async () => {
    const { user } = await setup();
    expect(input().placeholder).toBe('Last: 10');
    await user.click(button('Increase credits'));
    expect(input().value).toBe('11');
    await user.click(button('Decrease credits'));
    expect(input().value).toBe('10');
    await user.clear(input());
    await user.type(input(), '0.5');
    await user.click(button('Decrease credits'));
    expect(input().value).toBe('0');
  });

  it('saves a total, then clears it', async () => {
    const { user } = await setup(month());
    expect(input().placeholder).toBe('Total so far');
    vi.mocked(api.saveCreditDay).mockResolvedValue(month(day(DATE, 12, { used: 12 })));
    await user.type(input(), '12{Enter}');
    expect(api.saveCreditDay).toHaveBeenCalledWith(DATE, 12, false);
    expect(await screen.findByText('12 used since the previous total')).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith('Credits saved');

    vi.mocked(api.saveCreditDay).mockResolvedValue(month());
    await user.click(button('Clear'));
    expect(toast.success).toHaveBeenLastCalledWith('Credits cleared');
    expect(input().value).toBe('');
  });

  it('saves an emptied field as no total, and ignores an unchanged form', async () => {
    const { user } = await setup(month(day(DATE, 12)));
    fireEvent.submit(input().closest('form')!);
    expect(api.saveCreditDay).not.toHaveBeenCalled();
    vi.mocked(api.saveCreditDay).mockResolvedValue(month());
    await user.clear(input());
    await user.click(button('Save'));
    expect(api.saveCreditDay).toHaveBeenCalledWith(DATE, null, false);
  });

  it('marks a weekday as not worked', async () => {
    const { user } = await setup(month());
    vi.mocked(api.saveCreditDay).mockResolvedValue(month(day(DATE, null, { didNotWork: true })));
    await user.click(screen.getByLabelText("Didn't work"));
    expect(api.saveCreditDay).toHaveBeenCalledWith(DATE, null, true);
    expect(toast.success).toHaveBeenCalledWith('Credits saved');
    await waitFor(() => expect(input().disabled).toBe(true));
  });

  it('has no "didn\'t work" box at weekends', async () => {
    await setup(month(), '2026-05-02');
    expect(screen.queryByLabelText("Didn't work")).toBeNull();
  });

  it.each([
    [new ApiError(400, '{"error":"Out of order"}'), 'Out of order'],
    [new ApiError(400, '{}'), 'Enter a number with at most 2 decimals'],
    [new ApiError(400, 'plain text'), 'Failed to save credits'],
    [new ApiError(500, ''), 'Failed to save credits'],
    [new Error('offline'), 'Failed to save credits'],
  ])('explains a failed save (%s)', async (error, message) => {
    const { user } = await setup(month());
    vi.mocked(api.saveCreditDay).mockRejectedValue(error);
    await user.type(input(), '1{Enter}');
    expect(toast.error).toHaveBeenCalledWith(message);
  });

  it('reports a failed load', async () => {
    vi.mocked(api.getCreditMonth).mockRejectedValue(new Error('offline'));
    render(<CreditField date={DATE} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to load credits'));
  });

  it.each([true, false])('ignores a reply that arrives after leaving (ok=%s)', async (ok) => {
    vi.mocked(api.getCreditMonth).mockImplementation(() => ok ? Promise.resolve(month()) : Promise.reject(new Error('x')));
    render(<CreditField date={DATE} />).unmount();
    await act(async () => {});
    expect(toast.error).not.toHaveBeenCalled();
  });
});
