export type DayType = 'PTO' | 'PLANNING' | 'SUPPORT' | 'MISSED';

export interface EntryOverview {
  date: string;
  dayType: DayType | null;
}

export interface Entry {
  status: string;
  date: string;
  dayType: DayType | null;
  content: string | null;
}

export interface LoginResult {
  status: 'ok' | 'totp_required';
  sessionToken?: string;
  preAuthToken?: string;
}

export interface SessionCheck {
  status: string;
  userName: string;
}

export interface Todo {
  id: string;
  entryDate: string;
  content: string;
  completed: boolean;
  cancelled: boolean;
  position: number;
  /** Null for top-level todos; children are only one level deep. */
  parentId: string | null;
}

export interface TodoSummary {
  date: string;
  allCompleted: boolean;
}

export interface HeatMapEntry {
  entryDate: string;
  wordCount: number;
  dayType: DayType | null;
}

export interface HeatMapResponse {
  status: string;
  average: number;
  entries: HeatMapEntry[];
}

export interface CreditDay {
  date: string;
  monthTotal: number | null;
  didNotWork: boolean;
  /** Credits used since the previous logged total; null when no total was logged. */
  used: number | null;
}

export interface CreditMonth {
  used: number;
  workedDays: number;
  average: number | null;
  days: CreditDay[];
}
