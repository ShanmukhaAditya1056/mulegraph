/** Phase 4: Admin promotion and rollback of the live model, and the weekly drift check. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { api, as, db, grant, waitFor, activityOf } from './helpers';
import { weeklyDriftCheck } from '../src/lib/drift';

const ids: Record<string, number> = {};
const promote = (uid: string, id: number) => api().post(`/api/admin/models/${id}/promote`).set(as(uid));
const active = async () => (await db(`SELECT version FROM model_versions WHERE is_active`)).rows.map((r) => r.version);
const mlAnswers = (body: unknown, status = 200) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), { status }));

beforeAll(async () => {
  await grant('ops-admin', 'admin');
  await grant('ops-sup', 'supervisor');
  await db(`UPDATE model_versions SET is_active = false`);
  for (const [key, live, path] of [['old', true, 'models/registry/old.joblib'], ['new', false, 'models/registry/new.joblib'], ['iso', false, null]] as const) {
    ids[key] = (await db(
      `INSERT INTO model_versions (version, algorithm, trained_at, data_window, metrics, artifact_path, is_active)
       VALUES ($1, 'Random Forest', now(), 'test', '{}', $2, $3) RETURNING id`,
      [`Ops ${key}`, path, live]
    )).rows[0].id;
  }
});
afterEach(() => vi.restoreAllMocks());

describe('Promotion and rollback', () => {
  it('is for Admins only', async () => {
    mlAnswers({ version: 'Ops new' });
    await promote('ops-sup', ids.new).expect(403);
    expect(await active()).toEqual(['Ops old']);
  });

  it('refuses the live model, one without a saved file and an unknown one', async () => {
    mlAnswers({ version: 'x' });
    await promote('ops-admin', ids.old).expect(409);
    expect((await promote('ops-admin', ids.iso).expect(409)).body.error).toMatch(/No saved model file/);
    await promote('ops-admin', 999999).expect(404);
  });

  it('changes nothing when the ML service cannot load the model or is down', async () => {
    mlAnswers({ detail: 'This model cannot be loaded: gone' }, 409);
    expect((await promote('ops-admin', ids.new).expect(409)).body.error).toMatch(/cannot be loaded/);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network'));
    await promote('ops-admin', ids.new).expect(503);
    expect(await active()).toEqual(['Ops old']);
  });

  it('promotes, remembers the previous model, and rolls back to it', async () => {
    const ml = mlAnswers({ version: 'Ops new' });
    expect((await promote('ops-admin', ids.new).expect(200)).body).toEqual({ version: 'Ops new', previous: 'Ops old' });
    expect(JSON.parse(String(ml.mock.calls[0][1]!.body))).toEqual({ version: 'Ops new', artifact_path: 'models/registry/new.joblib' });
    expect(await active()).toEqual(['Ops new']);
    const rows = (await api().get('/api/model/versions').set(as('ops-sup')).expect(200)).body;
    expect(rows.find((r: any) => r.version === 'Ops old')).toMatchObject({ is_active: false, promotable: true, deactivated_at: expect.any(String) });
    expect(rows.find((r: any) => r.version === 'Ops iso').promotable).toBe(false);
    expect(rows[0]).not.toHaveProperty('artifact_path');

    await promote('ops-admin', ids.old).expect(200);
    expect(await active()).toEqual(['Ops old']);
    await waitFor(async () => (await activityOf('ops-admin')).filter((a) => a.action === 'promote_model').length === 2);
  });
});

describe('Weekly drift check', () => {
  const report = { features: [{ feature: 'senders', psi: 0.4, status: 'shifted' }], shifted: ['senders'], accounts: 10, model_version: 'Ops old' };

  it('waits for the ML service, then records one check a week', async () => {
    await db('DELETE FROM drift_checks');
    expect((await api().get('/api/model/drift/last').set(as('ops-sup')).expect(200)).body).toEqual({ check: null });
    mlAnswers({ detail: 'not scored yet' }, 503);
    expect(await weeklyDriftCheck()).toBeNull();

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mlAnswers(report);
    expect(await weeklyDriftCheck()).toMatchObject({ shifted: ['senders'], accounts: 10 });
    expect(await weeklyDriftCheck()).toBeNull(); // checked less than 7 days ago
    await db(`UPDATE drift_checks SET checked_at = now() - interval '8 days'`);
    expect(await weeklyDriftCheck()).not.toBeNull();

    const last = (await api().get('/api/model/drift/last').set(as('ops-sup')).expect(200)).body.check;
    expect(last).toMatchObject({ model_version: 'Ops old', shifted: ['senders'], labelled_flagged: expect.any(Number), labelled_flagged_mules: expect.any(Number) });
  });
});
