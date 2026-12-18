import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';

const auth = vi.hoisted(() => ({ role: 'bank_analyst' }));
vi.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { id: 1, role: auth.role, active: true } }) }));
vi.mock('../src/lib/firebase', () => ({ auth: {} }));

import CustomerReports from '../src/pages/CustomerReports';

const row = {
  ref: 'MG-C-2026-AAAAAA', bank: 'SBI', claim: { utr: 'UTR123456', amount: 5000, paid_at: '2026-12-01T10:00:00Z', sender: 'asha@oksbi', receiver: 'scam@okaxis' },
  match_status: 'matched', review_status: 'submitted', trust_level: 'L0', scam_type: 'task_scam', ncrp_ack_no: null, description: 'Paid for a task', reported_at: '2026-12-01T11:00:00Z',
  review_note: null, customer_name: 'Asha Rao', customer_phone: '+919000011111', files: 1,
};
const detail = { ...row, evidence: [{ id: 9, file_name: 'shot.png', mime: 'image/png', size: 2048, sha256: 'a'.repeat(64) }], scanned: false };

beforeEach(() => {
  vi.restoreAllMocks();
  auth.role = 'bank_analyst';
  vi.spyOn(axios, 'get').mockImplementation(async (url: string) => ({ data: url.endsWith(row.ref) ? detail : { reports: [row] } }));
});

describe('Customer reports page', () => {
  it('lists reports with the match hint, and says files were not scanned', async () => {
    render(<CustomerReports />);
    expect(await screen.findByTestId(`cr-match-${row.ref}`)).toHaveTextContent('Matches our records');
    fireEvent.click(screen.getByTestId(`cr-open-${row.ref}`));
    expect(await screen.findByTestId('cr-detail')).toHaveTextContent('not scanned for viruses');
    expect(screen.getByTestId('cr-file-9')).toHaveTextContent('shot.png');
  });

  it('verifies a report', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    render(<CustomerReports />);
    fireEvent.click(await screen.findByTestId(`cr-open-${row.ref}`));
    fireEvent.click(await screen.findByTestId('cr-verify'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toMatch(/\/customer-reports\/MG-C-2026-AAAAAA\/review$/);
    expect(post.mock.calls[0][1]).toEqual({ decision: 'verify', note: undefined });
  });

  it('will not reject without a reason', async () => {
    render(<CustomerReports />);
    fireEvent.click(await screen.findByTestId(`cr-open-${row.ref}`));
    fireEvent.click(await screen.findByTestId('cr-reject'));
    expect(screen.getByTestId('cr-reject-submit')).toBeDisabled();
    fireEvent.change(screen.getByTestId('cr-note'), { target: { value: 'Not our customer' } });
    expect(screen.getByTestId('cr-reject-submit')).toBeEnabled();
  });

  it('shows the server reason when a review is refused', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue({ response: { data: { error: 'This payment was not sent from an account of this bank.' } } });
    render(<CustomerReports />);
    fireEvent.click(await screen.findByTestId(`cr-open-${row.ref}`));
    fireEvent.click(await screen.findByTestId('cr-verify'));
    expect(await screen.findByTestId('cr-action-error')).toHaveTextContent('not sent from an account of this bank');
  });

  it('lets an investigator read but not decide', async () => {
    auth.role = 'investigator';
    render(<CustomerReports />);
    fireEvent.click(await screen.findByTestId(`cr-open-${row.ref}`));
    await screen.findByTestId('cr-detail');
    expect(screen.queryByTestId('cr-verify')).toBeNull();
  });
});
