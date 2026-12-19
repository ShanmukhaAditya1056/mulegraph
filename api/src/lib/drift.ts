import { query } from '../db/postgres';
import { emit } from '../realtime';
import { mlUrl } from './ml';

/**
 * The weekly drift check (plan section 9.3). Does nothing if the last one is less than 7 days old or the
 * ML service has no report yet, so it is safe to call often and survives restarts.
 * PSI above 0.2 on any feature raises a system_health warning to Admins.
 */
export const weeklyDriftCheck = async () => {
  const recent = await query(`SELECT 1 FROM drift_checks WHERE checked_at > now() - interval '7 days' LIMIT 1`);
  if (recent.rows.length) return null;
  const res = await fetch(`${mlUrl()}/drift`);
  if (!res.ok) return null;
  const report = (await res.json()) as { features: { feature: string; psi: number; status: string }[]; shifted: string[]; accounts: number; model_version: string };

  // Precision on recent labelled cases: of the flagged accounts an investigator has since decided on, how many were mules.
  const labelled = (await query(`
    SELECT COUNT(*)::int AS flagged, COUNT(*) FILTER (WHERE l.label = 'mule')::int AS mules
    FROM (SELECT DISTINCT ON (account_id) account_id, label FROM labels
          WHERE labelled_at > now() - interval '90 days' ORDER BY account_id, labelled_at DESC, id DESC) l
    JOIN model_results m ON m.account_id = l.account_id AND m.is_anomaly`)).rows[0];

  const saved = (await query(
    `INSERT INTO drift_checks (model_version, accounts, features, shifted, labelled_flagged, labelled_flagged_mules)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [report.model_version, report.accounts, JSON.stringify(report.features), report.shifted, labelled.flagged, labelled.mules]
  )).rows[0];
  if (report.shifted.length) {
    console.warn(`Model drift: PSI above 0.2 for ${report.shifted.join(', ')}`);
    emit('system_health', { kind: 'model_drift', features: report.shifted }, ['admins']);
  }
  return saved;
};
