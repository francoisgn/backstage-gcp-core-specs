import { useId } from 'react';

/** A selectable reporting period. */
export interface Period {
  id: string;
  label: string;
}

/** Default periods of the suite dashboards; ids are opaque to the component. */
export const DEFAULT_PERIODS: Period[] = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'mtd', label: 'Month to date' },
];

/** Period picker shared by the suite dashboards. */
export function PeriodSelector(props: {
  value: string;
  onChange: (id: string) => void;
  periods?: Period[];
  label?: string;
}) {
  const id = useId();
  const periods = props.periods ?? DEFAULT_PERIODS;
  return (
    <label htmlFor={id} style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
      {props.label ?? 'Period'}
      <select id={id} value={props.value} onChange={e => props.onChange(e.target.value)}>
        {periods.map(p => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}
