import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import { fetchApiRef } from '@backstage/core-plugin-api';
import {
  AuditLogTable,
  CsvExportButton,
  EmptyState,
  gcpCoreApiRef,
  KpiTile,
  PeriodSelector,
  ProjectPicker,
  ShadowModeBadge,
  StatusChip,
} from '../index';

describe('presentational components', () => {
  it('StatusChip always shows a text label', () => {
    render(<StatusChip status="amber" />);
    expect(screen.getByRole('status')).toHaveTextContent('Amber');
  });

  it('ShadowModeBadge renders only in shadow mode', () => {
    const { rerender } = render(<ShadowModeBadge shadowMode />);
    expect(screen.getByText('Shadow mode')).toBeInTheDocument();
    rerender(<ShadowModeBadge shadowMode={false} />);
    expect(screen.queryByText('Shadow mode')).not.toBeInTheDocument();
  });

  it('KpiTile and EmptyState render their content', () => {
    render(
      <>
        <KpiTile label="Seats used" value={42} hint="of 50" />
        <EmptyState title="Nothing here" description="Try another period" />
      </>,
    );
    expect(screen.getByLabelText('Seats used')).toHaveTextContent('42');
    expect(screen.getByRole('note')).toHaveTextContent('Try another period');
  });

  it('PeriodSelector reports the chosen period', () => {
    const onChange = jest.fn();
    render(<PeriodSelector value="7d" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '30d' } });
    expect(onChange).toHaveBeenCalledWith('30d');
  });

  it('AuditLogTable shows rows or an empty state', () => {
    const { rerender } = render(<AuditLogTable entries={[]} />);
    expect(screen.getByText('No audit entries')).toBeInTheDocument();
    rerender(<AuditLogTable entries={[{ id: 1, actor: 'a@example.com', action: 'x', target: 't', dryRun: true }]} />);
    expect(screen.getByText('shadow')).toBeInTheDocument();
  });
});

describe('ProjectPicker', () => {
  const projects = [
    { projectId: 'demo-a', displayName: 'A', labels: {}, accessLevel: 'configure' as const, accessSource: 'simulated', environment: 'dev' },
  ];

  it('lists the projects at the requested level and returns the chosen one', async () => {
    const api = { getMyProjects: jest.fn(async () => projects) };
    const onChange = jest.fn();
    render(
      <TestApiProvider apis={[[gcpCoreApiRef, api]]}>
        <ProjectPicker minLevel="configure" onChange={onChange} />
      </TestApiProvider>,
    );
    const select = await screen.findByLabelText('GCP project');
    expect(api.getMyProjects).toHaveBeenCalledWith('configure');
    fireEvent.change(select, { target: { value: 'demo-a' } });
    expect(onChange).toHaveBeenCalledWith(projects[0]);
  });

  it('shows an error when the backend fails', async () => {
    const api = { getMyProjects: jest.fn(async () => { throw new Error('HTTP 500'); }) };
    render(
      <TestApiProvider apis={[[gcpCoreApiRef, api]]}>
        <ProjectPicker onChange={jest.fn()} />
      </TestApiProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 500');
  });
});

describe('CsvExportButton', () => {
  it('reports a failed export', async () => {
    const fetchApi = { fetch: jest.fn(async () => ({ ok: false, status: 500 }) as Response) };
    render(
      <TestApiProvider apis={[[fetchApiRef, fetchApi]]}>
        <CsvExportButton url="/api/x.csv" filename="x.csv" />
      </TestApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Export failed'));
  });
});
