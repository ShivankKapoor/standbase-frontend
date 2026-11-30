import { describe, expect, it } from 'vitest';
import {
  buildHeatmapWeeks, computeQuartileThresholds, getBucket, getBusiestDayOfWeek, getCurrentStreak,
  getLongestStreak, getMostWordsDay, getTotalWords, getWeeklyAverage,
} from './heatmap';
import { formatCredits } from './credits';
import { formatTalkingTime, talkingTime } from './utils';
import type { HeatMapEntry } from '../types';

const entry = (entryDate: string, wordCount: number): HeatMapEntry => ({ entryDate, wordCount, dayType: null });
// A Wednesday.
const today = new Date(2026, 4, 27);

describe('buckets', () => {
  it('has zero thresholds with nothing written', () => {
    expect(computeQuartileThresholds([entry('2026-05-01', 0)])).toEqual([0, 0, 0]);
  });

  it('takes exact and interpolated quartiles', () => {
    expect(computeQuartileThresholds([1, 2, 3, 4, 5].map((n) => entry('d', n)))).toEqual([2, 3, 4]);
    expect(computeQuartileThresholds([10, 20].map((n) => entry('d', n)))).toEqual([12.5, 15, 17.5]);
  });

  it.each([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]])('puts %i words in bucket %i', (words, bucket) => {
    expect(getBucket(words, [1, 2, 3])).toBe(bucket);
  });
});

describe('buildHeatmapWeeks', () => {
  it('lays out 365 days in whole weeks', () => {
    const weeks = buildHeatmapWeeks([{ entryDate: '2026-05-27', wordCount: 5, dayType: 'PTO' }], today);
    const days = weeks.flat().filter((c) => c !== null);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(days).toHaveLength(365);
    expect(days.at(-1)).toEqual({ date: '2026-05-27', wordCount: 5, bucket: 1, dayType: 'PTO' });
  });
});

describe('summaries', () => {
  const entries = [entry('2026-05-25', 10), entry('2026-05-26', 31), entry('2026-05-01', 20), entry('2026-05-02', 0)];

  it('finds the longest entry and totals', () => {
    expect(getMostWordsDay(entries)?.entryDate).toBe('2026-05-26');
    expect(getMostWordsDay([])).toBeNull();
    expect(getTotalWords(entries)).toBe(61);
  });

  it('averages the last seven days', () => {
    expect(getWeeklyAverage(entries, today)).toBe(21);
    expect(getWeeklyAverage([], today)).toBe(0);
  });

  it('names the busiest weekday', () => {
    expect(getBusiestDayOfWeek(entries)).toBe('Tuesday');
    expect(getBusiestDayOfWeek([entry('2026-05-02', 0)])).toBeNull();
  });
});

describe('streaks', () => {
  const week = ['2026-05-21', '2026-05-22', '2026-05-25', '2026-05-26'].map((d) => entry(d, 1));

  it('skips weekends and does not break on an unwritten today', () => {
    expect(getCurrentStreak(week, today)).toBe(4);
    expect(getCurrentStreak([...week, entry('2026-05-27', 1)], today)).toBe(5);
  });

  it('counts back from Friday at the weekend, and from Friday on an empty Monday', () => {
    expect(getCurrentStreak(week.slice(0, 2), new Date(2026, 4, 24))).toBe(2);
    expect(getCurrentStreak(week.slice(0, 2), new Date(2026, 4, 25))).toBe(2);
  });

  it('keeps the longest run', () => {
    const entries = [...week, entry('2026-05-11', 1)];
    expect(getLongestStreak(entries, today)).toBe(4);
    expect(getLongestStreak([], today)).toBe(0);
  });
});

describe('formatting', () => {
  it('formats credits to at most two decimals', () => {
    expect(formatCredits(1.236)).toBe((1.24).toLocaleString());
  });

  it('estimates talking time', () => {
    expect(talkingTime('one two  three', 60)).toEqual({ words: 3, mins: 0, secs: 3, totalSeconds: 3 });
    expect(formatTalkingTime('   ')).toBe('0s');
    expect(formatTalkingTime('a b c', 60)).toBe('3s');
    expect(formatTalkingTime('w '.repeat(90), 60)).toBe('1m 30s');
  });
});
