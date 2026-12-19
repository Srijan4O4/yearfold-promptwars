export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MAX_RECORDS = 1200;
export const MAX_TEXT = 1800;
export type Persona = 'personal' | 'team';
export type SourceType = 'journal' | 'calendar' | 'spreadsheet' | 'project' | 'notes';
export type RecordItem = {
  id: string;
  source: string;
  sourceType: SourceType;
  location: string;
  date: string;
  text: string;
  energy: number | null;
  amount: number | null;
  currency: string;
  tags: string[];
  private: boolean;
};
export type Month = { month: number; label: string; count: number; energy: number | null; ratings: number; ids: string[] };
export type Metrics = { year: number | null; months: Month[]; total: number; undated: number; outside: number; sources: number };
export type Finding = {
  id: string;
  kind: 'Pattern' | 'Turning point' | 'Blind spot';
  title: string;
  text: string;
  limitation: string;
  confidence: 'Strong' | 'Moderate' | 'Thin';
  ids: string[];
};
export type Action = { period: 'Q1' | 'Q2' | 'Q3' | 'Q4'; title: string; step: string; measure: string; ids: string[] };
export type Revision = { title: string; note: string; ids: string[]; share: boolean };
export type ReviewInput = { records: RecordItem[]; persona: Persona; year: number | null; revisions: Revision[]; ai: boolean };
export type Review = { findings: Finding[]; actions: Action[] };
export type Answer = { text: string; limitation: string; ids: string[] };
export type Story = { title: string; sections: Array<{ text: string; ids: string[] }> };
export type Engine = 'gemini' | 'local';

export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function clean(value: unknown, length = MAX_TEXT): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, length) : '';
}
