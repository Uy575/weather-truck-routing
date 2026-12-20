const dayTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const fullDayTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** "Tue 14:30" in the viewer's own time zone. */
export function formatDayTime(iso: string | Date): string {
  return dayTime.format(typeof iso === 'string' ? new Date(iso) : iso);
}

/** "Tue 22 Dec, 14:30" in the viewer's own time zone. */
export function formatFullDayTime(iso: string | Date): string {
  return fullDayTime.format(typeof iso === 'string' ? new Date(iso) : iso);
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return `${hours} h ${String(rest).padStart(2, '0')} min`;
}

export function formatMiles(miles: number): string {
  return `${miles >= 100 ? whole.format(miles) : oneDecimal.format(miles)} mi`;
}

export function formatNumber(value: number): string {
  return whole.format(value);
}

/** Value for an <input type="datetime-local"> in local time. */
export function toLocalInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}
