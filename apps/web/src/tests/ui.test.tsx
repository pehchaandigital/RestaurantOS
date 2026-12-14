import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DemoBanner } from '../components/ui/DemoBanner';
import { LiveTimer } from '../components/ui/LiveTimer';
import { StatusBadge } from '../components/ui/StatusBadge';

describe('Web UI Components', () => {
  it('renders DEMO MODE banner only when isDemo is true', () => {
    const { rerender } = render(<DemoBanner isDemo={false} />);
    expect(screen.queryByText(/DEMO MODE/i)).not.toBeInTheDocument();

    rerender(<DemoBanner isDemo={true} />);
    expect(screen.getByText(/DEMO MODE:/i)).toBeInTheDocument();
  });

  it('renders LiveTimer in HH:MM:SS format from server timestamp', () => {
    const tenMinsAgo = new Date(Date.now() - 605 * 1000).toISOString();
    render(<LiveTimer startedAt={tenMinsAgo} warningMinutes={45} overdueMinutes={60} />);
    expect(screen.getByText(/00:10:0/)).toBeInTheDocument();
  });

  it('renders StatusBadge with accessible status label', () => {
    render(<StatusBadge status="OCCUPIED" />);
    expect(screen.getByText('OCCUPIED')).toBeInTheDocument();
  });
});
