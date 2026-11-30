import { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAt } from '../../test/render';
import { DayCell } from './DayCell';
import { MonthCalendar } from './MonthCalendar';
import { ScrollCalendar } from './ScrollCalendar';

const path = () => screen.getByTestId('location').textContent;
const day = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 4, 2, 12)); // Saturday 2 May 2026
});

describe('DayCell', () => {
  const base = { day: 3, isToday: false, isSelected: false, isWeekend: false, hasEntry: false, dayType: null, todoStatus: null, onClick: () => {} };

  it.each([
    [{}, 'Day 3'],
    [{ hasEntry: true }, 'Day 3, has standup'],
    [{ hasEntry: true, dayType: 'PTO' as const, todoStatus: 'done' as const }, 'Day 3, has standup, tasks done'],
    [{ todoStatus: 'pending' as const, isWeekend: true }, 'Day 3, tasks pending'],
    [{ isToday: true, isSelected: true }, 'Day 3'],
    [{ isSelected: true }, 'Day 3'],
  ])('labels itself (%o)', (props, label) => {
    renderAt(<DayCell {...base} {...props} />);
    expect(day(label).getAttribute('aria-pressed')).toBe(String('isSelected' in props));
  });
});

describe('MonthCalendar', () => {
  const props = () => ({
    year: 2026,
    month: 5,
    entries: [{ date: '2026-05-04', dayType: null }],
    todoSummary: { '2026-05-04': true, '2026-05-05': false },
    selectedDate: '2026-05-06',
    onSelectDate: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onToday: vi.fn(),
  });

  it('shows the month and wires up its controls', async () => {
    const p = props();
    const { user } = renderAt(<MonthCalendar {...p} />);
    expect(screen.getByRole('heading', { name: 'May 2026' })).toBeTruthy();
    expect(day('Day 4, has standup, tasks done')).toBeTruthy();
    expect(day('Day 5, tasks pending')).toBeTruthy();

    await user.click(day('Previous month'));
    await user.click(day('Next month'));
    await user.click(day('Today'));
    await user.click(day('Day 7'));
    expect(p.onPrev).toHaveBeenCalled();
    expect(p.onNext).toHaveBeenCalled();
    expect(p.onToday).toHaveBeenCalled();
    expect(p.onSelectDate).toHaveBeenCalledWith('2026-05-07');
  });

  it('changes month on a horizontal swipe only', () => {
    const p = props();
    renderAt(<MonthCalendar {...p} />);
    const grid = day('Day 7').closest('.touch-pan-y')!;
    const swipe = (dx: number, dy = 0) => {
      fireEvent.touchStart(grid, { touches: [{ clientX: 200, clientY: 200 }] });
      fireEvent.touchEnd(grid, { changedTouches: [{ clientX: 200 + dx, clientY: 200 + dy }] });
    };

    fireEvent.touchEnd(grid, { changedTouches: [{ clientX: 0, clientY: 0 }] });
    swipe(20);
    swipe(80, 100);
    expect(p.onNext).not.toHaveBeenCalled();
    expect(p.onPrev).not.toHaveBeenCalled();
    swipe(-100);
    swipe(100);
    expect(p.onNext).toHaveBeenCalledTimes(1);
    expect(p.onPrev).toHaveBeenCalledTimes(1);
  });

  it('slides in from the side the month changed toward', () => {
    let show: (month: number) => void = () => {};
    function Harness() {
      const [month, setMonth] = useState(5);
      show = setMonth;
      return <MonthCalendar {...props()} month={month} />;
    }
    const { container } = renderAt(<Harness />);
    act(() => show(6));
    expect(container.querySelector('.animate-slide-in-right')).toBeTruthy();
    act(() => show(4));
    expect(container.querySelector('.animate-slide-in-left')).toBeTruthy();
  });

  it.each([['Open Standup', '/entry/2026-05-07'], ['Open Tasks', '/todos/2026-05-07']])(
    'right-click offers "%s"', async (item, target) => {
      const { user } = renderAt(<MonthCalendar {...props()} />);
      fireEvent.contextMenu(day('Day 7'), { clientX: 5000, clientY: 5000 });
      await user.click(day(item));
      expect(path()).toBe(target);
      expect(screen.queryByRole('button', { name: item })).toBeNull();
    });

  it('closes the right-click menu on Escape or an outside click, not other keys', async () => {
    const { user } = renderAt(<MonthCalendar {...props()} />);
    const open = () => fireEvent.contextMenu(day('Day 7'), { clientX: 10, clientY: 10 });
    const menu = () => screen.queryByRole('button', { name: 'Open Tasks' });

    open();
    await user.keyboard('a');
    fireEvent.click(menu()!.parentElement!);
    expect(menu()).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(menu()).toBeNull();
    open();
    await user.click(document.body);
    expect(menu()).toBeNull();
  });
});

describe('ScrollCalendar', () => {
  function setup() {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    vi.setSystemTime(new Date(2026, 4, 2, 12));
    // jsdom has no layout: give each month block a 100px slot.
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'SECTION' ? Array.from(this.parentElement!.children).indexOf(this) * 100 : 0;
    });
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo;
    const ensureMonth = vi.fn();
    const onSelectDate = vi.fn();
    const view = renderAt(
      <ScrollCalendar
        entryMap={{ '2026-05-04': 'PTO' }}
        todoSummary={{ '2026-05-04': true, '2026-05-05': false }}
        selectedDate="2026-05-06"
        onSelectDate={onSelectDate}
        ensureMonth={ensureMonth}
      />,
    );
    const scroller = view.container.querySelector<HTMLElement>('.overflow-y-auto')!;
    return { ...view, ensureMonth, onSelectDate, scrollTo, scroller };
  }

  it('starts on the current month, loads around it and selects days', () => {
    const { scrollTo, ensureMonth, onSelectDate } = setup();
    expect(scrollTo).toHaveBeenCalledWith({ top: 1800, behavior: 'auto' });
    act(() => vi.runAllTimers());
    expect(ensureMonth).toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Day 4, has standup, tasks done' })[0]);
    expect(onSelectDate).toHaveBeenCalledWith('2026-05-04');

    fireEvent.click(day('Today'));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1800, behavior: 'smooth' });
  });

  it('follows scrolling, updating the year and loading months once settled', () => {
    const { scroller, ensureMonth } = setup();
    act(() => vi.runAllTimers());
    ensureMonth.mockClear();

    scroller.scrollTop = 3600; // the last month
    fireEvent.scroll(scroller);
    act(() => vi.advanceTimersByTime(20));
    expect(screen.getByText('2027')).toBeTruthy();
    expect(ensureMonth).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(200));
    expect(ensureMonth.mock.calls).toEqual([[2027, 10], [2027, 11]]);
  });
});
