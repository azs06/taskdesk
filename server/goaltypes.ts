// The first metric keeps the original storage format for existing Bots.
export const charts = ['area', 'line', 'bars', 'steps', 'dots', 'lollipop', 'progress'] as const;
export const chartColors = ['blue', 'green', 'purple', 'orange', 'gray'] as const;
export type Chart = (typeof charts)[number];
export type Goal = {
  id: string;
  metric: string;
  description?: string;
  source: string;
  unit: string;
  chart?: Chart;
  chartOverride?: Chart;
  color?: (typeof chartColors)[number];
  markers?: boolean;
  target: number;
  direction: 'up' | 'down';
  readings: { at: number; value: number | null; note?: string }[];
  tracking: boolean;
  remaining: number;
  paused: boolean;
};
export type Metrics = { goal?: Goal; moreGoals?: Goal[] };
export function metrics(bot?: Metrics | null): Goal[] {
  return bot?.goal ? [bot.goal, ...(bot.moreGoals ?? [])] : [];
}
export function metricFields([goal, ...rest]: Goal[]): Metrics {
  return { goal, moreGoals: rest.length ? rest : undefined };
}
