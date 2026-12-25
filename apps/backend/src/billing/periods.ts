export interface Window {
  kind: 'DAY' | 'MONTH' | 'TOTAL' | 'BILLING';
  start: Date;
  end: Date | null;
}

function monthlyDate(anchor: Date, year: number, month: number) {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(anchor.getUTCDate(), last),
      anchor.getUTCHours(),
      anchor.getUTCMinutes(),
      anchor.getUTCSeconds(),
      anchor.getUTCMilliseconds(),
    ),
  );
}

export function anchoredMonth(anchor: Date, at: Date): Window {
  const year = at.getUTCFullYear(),
    month = at.getUTCMonth();
  const thisMonth = monthlyDate(anchor, year, month);
  return at < thisMonth
    ? { kind: 'MONTH', start: monthlyDate(anchor, year, month - 1), end: thisMonth }
    : { kind: 'MONTH', start: thisMonth, end: monthlyDate(anchor, year, month + 1) };
}
