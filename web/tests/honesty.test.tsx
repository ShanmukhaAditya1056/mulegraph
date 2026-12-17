import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axios from 'axios';

vi.mock('../src/components/PaymentGraph', () => ({ default: () => <div /> }));

import Analytics from '../src/pages/Analytics';
import AIExplanation from '../src/pages/AIExplanation';
import Reports from '../src/pages/Reports';
import EvidenceVerification from '../src/pages/EvidenceVerification';
import AccountInvestigation from '../src/pages/AccountInvestigation';
import { networkElements } from '../src/components/paymentGraphData';

// Pages may only show what the API returned. `replies` maps a URL ending to its body; anything else fails.
let replies: Record<string, unknown> = {};
beforeEach(() => {
  replies = {};
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    const key = Object.keys(replies).find((k) => url.endsWith(k));
    if (!key) throw new Error(`no reply for ${url}`);
    return { data: replies[key] };
  });
});

const show = (page: React.ReactNode, address = '/', path = '*') =>
  render(<MemoryRouter initialEntries={[address]}><Routes><Route path={path} element={page} /></Routes></MemoryRouter>);

const METRICS = {
  model: 'Test Forest', cutoff: 0.37, trained_at: '2026-09-01T10:00:00Z', train_accounts: 900, train_mules: 90, test_accounts: 300, test_mules: 30,
  test_metrics: { Precision: 0.812, Recall: 0.734, F1: 0.771, 'PR-AUC': 0.845 },
  comparison: [
    { model: 'Test Forest', Precision: 0.812, Recall: 0.734, F1: 0.771, 'PR-AUC': 0.845, 'ROC-AUC': 0.9, 'ms per 1,000 accounts': 3.2 },
    { model: 'Test Forest, generator data only', Precision: 0.999, Recall: 0.999, F1: 0.999, 'PR-AUC': 0.999, 'ROC-AUC': 0.999, 'ms per 1,000 accounts': null },
  ],
};

describe('Analytics', () => {
  it('shows the live model and its test results from the API, marked as synthetic', async () => {
    replies = { '/api/model/metrics': METRICS };
    show(<Analytics />);
    expect(await screen.findByTestId('analytics-model')).toHaveTextContent('Test Forest');
    expect(screen.getByTestId('analytics-precision')).toHaveTextContent('81.2%');
    expect(screen.getByTestId('analytics-recall')).toHaveTextContent('73.4%');
    expect(screen.getByTestId('analytics-synthetic-note')).toHaveTextContent('synthetic');
    expect(screen.getByTestId('analytics-comparison-table')).not.toHaveTextContent('generator data only');
  });

  it('shows no figures when the ML service is down', async () => {
    show(<Analytics />);
    expect(await screen.findByTestId('analytics-unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('analytics-precision')).toBeNull();
  });
});

describe('AI explanation', () => {
  it('starts empty, without a made-up account', () => {
    show(<AIExplanation />);
    expect(screen.getByTestId('explanation-empty')).toBeInTheDocument();
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('shows the score and reasons the model returned', async () => {
    replies = { '/api/analysis/A1': { scored: true, model: 'Test Forest', scored_at: '2026-09-01T10:00:00Z', risk_level: 'High', overall_score: 0.77, explanations: [{ feature: '9 senders', importance: 0.35, percentile: 97 }] } };
    show(<AIExplanation />, '/?account=A1');
    expect(await screen.findByTestId('explanation-risk-chip')).toHaveTextContent('High Risk (77%)');
    expect(screen.getByTestId('explanation-feature-name-0')).toHaveTextContent('9 senders');
    expect(screen.getByTestId('explanation-feature-score-0')).toHaveTextContent('+0.35');
  });

  it('gives no score for an account the model has not scored', async () => {
    replies = { '/api/analysis/A1': { scored: false, explanations: [] } };
    show(<AIExplanation />, '/?account=A1');
    expect(await screen.findByTestId('explanation-not-scored')).toBeInTheDocument();
    expect(screen.queryByTestId('explanation-risk-chip')).toBeNull();
  });

  it('says so when the ML service is down', async () => {
    show(<AIExplanation />, '/?account=A1');
    expect(await screen.findByTestId('explanation-unavailable')).toBeInTheDocument();
  });
});

describe('Reports', () => {
  const generate = async (account: object) => {
    replies = { '/api/accounts/A1': { account_id: 'A1', stats: {}, ...account }, '/api/accounts/A1/network': { edges: [] } };
    show(<Reports />);
    fireEvent.change(screen.getByTestId('reports-target-id'), { target: { value: 'A1' } });
    fireEvent.click(screen.getByTestId('reports-generate'));
    await screen.findByTestId('reports-summary');
  };

  it('prints the real score, tier and reasons', async () => {
    await generate({ risk: { score: 63, tier: 'medium', reasons: ['9 senders'] } });
    expect(screen.getByTestId('reports-risk-score')).toHaveTextContent('63/100');
    expect(screen.getByTestId('reports-risk-level')).toHaveTextContent('Medium');
    expect(screen.getByTestId('reports-key-findings')).toHaveTextContent('9 senders');
  });

  it('says when an account is not scored', async () => {
    await generate({ risk: null });
    expect(screen.getByTestId('reports-risk-score')).toHaveTextContent('Not scored');
  });

  it('leaves out the parts that are unticked', async () => {
    await generate({ risk: null });
    fireEvent.click(screen.getByTestId('reports-include-graph'));
    fireEvent.click(screen.getByTestId('reports-include-explanation'));
    expect(screen.queryByTestId('reports-graph')).toBeNull();
    expect(screen.queryByTestId('reports-key-findings')).toBeNull();
  });
});

describe('Evidence', () => {
  const check = async () => {
    show(<EvidenceVerification />);
    const file = new File(['evidence'], 'a.png', { type: 'image/png' });
    file.arrayBuffer = async () => new TextEncoder().encode('evidence').buffer as ArrayBuffer;
    URL.createObjectURL = () => 'blob:x';
    fireEvent.change(screen.getByTestId('evidence-file-input'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId('evidence-verify-button')).toBeEnabled());
    expect(screen.getByTestId('evidence-status')).toHaveTextContent('Not checked yet');
    fireEvent.click(screen.getByTestId('evidence-verify-button'));
  };

  it.each([
    ['Match', { '/api/evidence/verify': { match: true } }],
    ['No match', { '/api/evidence/verify': { match: false } }],
    ['Could not check', {}],
  ])('can answer "%s"', async (title, r) => {
    replies = r;
    await check();
    await waitFor(() => expect(screen.getByTestId('evidence-status')).toHaveTextContent(new RegExp(`^${title}$`)));
  });
});

describe('Account investigation', () => {
  it('gives an unscored account no score', async () => {
    replies = { '/api/accounts/A1': { account_id: 'A1', stats: {}, risk: null }, '/timeline': { timeline: [] }, '/network': { edges: [] } };
    show(<AccountInvestigation />, '/investigations/A1', '/investigations/:id');
    await waitFor(() => expect(screen.getByTestId('investigation-not-scored')).toHaveTextContent('has not been scored yet'));
    expect(screen.queryByText('0/100')).toBeNull();
  });
});

describe('networkElements', () => {
  it('groups accounts by the tier the API gives them', () => {
    const els = networkElements([{ source: { id: 'A', label: 'a', tier: 'high' }, target: { id: 'B', label: 'b', tier: null }, amount: '₹5' }, { source: { id: 'B', label: 'b' }, target: { id: 'C', label: 'c', tier: 'high' } }], 'A');
    expect(els.filter((e) => e.data.id).map((e) => [e.data.id, e.data.group, e.data.tier])).toEqual([['A', 'target', 'high'], ['B', 'connected', 'normal'], ['C', 'suspicious', 'high']]);
  });
});
