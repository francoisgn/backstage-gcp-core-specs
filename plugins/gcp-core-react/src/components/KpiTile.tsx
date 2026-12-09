import { ReactNode } from 'react';
import { cssVar, gcpSuiteTokens, RagStatus } from '../theme';

/** A labelled figure (seats used, spend this month…) with an optional hint and RAG accent. */
export function KpiTile(props: { label: string; value: ReactNode; hint?: ReactNode; status?: RagStatus }) {
  const accent = props.status ? gcpSuiteTokens.rag[props.status] : gcpSuiteTokens.accents['gcp-core'];
  return (
    <section
      aria-label={props.label}
      style={{
        borderLeft: `4px solid ${cssVar('kpi-accent', accent)}`,
        borderRadius: gcpSuiteTokens.radius,
        padding: '12px 16px',
        minWidth: 160,
      }}
    >
      <div style={{ fontSize: 12, opacity: 0.8 }}>{props.label}</div>
      <div style={{ fontSize: 28, fontWeight: 500, fontFamily: gcpSuiteTokens.fontFamily }}>{props.value}</div>
      {props.hint && <div style={{ fontSize: 12, opacity: 0.7 }}>{props.hint}</div>}
    </section>
  );
}
