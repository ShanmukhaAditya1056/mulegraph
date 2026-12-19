import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';

const profile = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { id: 1, role: profile.role, active: true } }) }));
vi.mock('../src/lib/firebase', () => ({ auth: {} }));

import ModelOps from '../src/components/ModelOps';

const version = (id: number, extra: object) => ({ id, version: `v${id}`, algorithm: 'Random Forest', trained_at: '2026-12-10T10:00:00Z', data_window: 'test', metrics: { by_time: { Precision: 0.9, Recall: 0.8, 'PR-AUC': 0.85 } }, is_active: false, promotable: true, deactivated_at: null, ...extra });
const VERSIONS = [version(1, { is_active: true }), version(2, { deactivated_at: '2026-12-12T10:00:00Z' }), version(3, {}), version(4, { promotable: false, algorithm: 'Isolation Forest' })];
const ANSWERS: Record<string, unknown> = {
  '/versions': VERSIONS,
  '/drift': { features: [{ feature: 'log_sent', psi: 0.31, status: 'shifted' }], shifted: ['log_sent'], accounts: 10, scored_at: '2026-12-19T10:00:00' },
  '/drift/last': { check: { checked_at: '2026-12-18T10:00:00Z', shifted: [], labelled_flagged: 5, labelled_flagged_mules: 4 } },
  '/labels': { by_month: [{ month: '2026-12', label: 'mule', n: 3 }] },
};

beforeEach(() => {
  profile.role = 'admin';
  vi.restoreAllMocks();
  vi.spyOn(axios, 'get').mockImplementation(async (url: string) => ({ data: ANSWERS[url.split('/api/model')[1]] }));
});

describe('Model registry, drift and labels', () => {
  it('lets an Admin promote or roll back, only where there is a model file', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    const onPromoted = vi.fn();
    render(<ModelOps servedVersion="v1" onPromoted={onPromoted} />);
    expect(await screen.findByTestId('analytics-promote-2')).toHaveTextContent('Roll back to this');
    expect(screen.getByTestId('analytics-promote-3')).toHaveTextContent('Promote');
    expect(screen.getByTestId('analytics-version-4')).toHaveTextContent('No model file');
    fireEvent.click(screen.getByTestId('analytics-promote-2'));
    expect(post).not.toHaveBeenCalled(); // asks first
    fireEvent.click(screen.getByTestId('analytics-promote-confirm'));
    await waitFor(() => expect(onPromoted).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toMatch(/\/api\/admin\/models\/2\/promote$/);
  });

  it('shows other roles the registry without buttons, plus drift and labels', async () => {
    profile.role = 'auditor';
    render(<ModelOps servedVersion="v9" onPromoted={() => {}} />);
    expect(await screen.findByTestId('analytics-version-2')).toBeInTheDocument();
    expect(screen.queryByTestId('analytics-promote-2')).toBeNull();
    expect(screen.getByTestId('analytics-drift')).toHaveTextContent('1 of 1 features have shifted');
    expect(screen.getByTestId('analytics-drift-check')).toHaveTextContent('4 of 5 flagged accounts');
    expect(screen.getByTestId('analytics-labels-table')).toHaveTextContent('2026-12');
    expect(screen.getByText(/still serving v9/)).toBeInTheDocument();
  });

  it('says why when there is no drift report, and shows a refused promotion', async () => {
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.endsWith('/drift')) throw { response: { data: { error: 'Model has not scored the accounts yet' } } };
      return { data: ANSWERS[url.split('/api/model')[1]] };
    });
    vi.spyOn(axios, 'post').mockRejectedValue({ response: { data: { error: 'This model cannot be loaded: gone' } } });
    render(<ModelOps servedVersion={null} onPromoted={() => {}} />);
    fireEvent.click(await screen.findByTestId('analytics-promote-3'));
    fireEvent.click(screen.getByTestId('analytics-promote-confirm'));
    expect(await screen.findByTestId('analytics-model-error')).toHaveTextContent('cannot be loaded');
    expect(screen.getByTestId('analytics-drift')).toHaveTextContent('has not scored');
  });
});
