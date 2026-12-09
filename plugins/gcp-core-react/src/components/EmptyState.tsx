import { ReactNode } from 'react';

/** Explains why a list is empty and what to do next. */
export function EmptyState(props: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div role="note" style={{ padding: 24, textAlign: 'center' }}>
      <h3 style={{ margin: '0 0 8px' }}>{props.title}</h3>
      {props.description && <p style={{ margin: '0 0 12px', opacity: 0.8 }}>{props.description}</p>}
      {props.action}
    </div>
  );
}
