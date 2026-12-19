"""Record the trained models in model_versions (api/db/migrations/010).

  python register.py

The model train.py wrote is kept as its own file and registered; it becomes the live one only if nothing is
live yet. The models compared in compare.py are registered as candidates. Nothing here changes what the service
serves once a model is live: an Admin promotes or rolls back on the Analytics page.
"""
import csv
import json
import os
from datetime import datetime
from pathlib import Path

import joblib
import pg8000.native
from dotenv import load_dotenv

import registry

HERE = Path(__file__).parent
load_dotenv(HERE.parent / 'api' / '.env')

WORLD_WINDOW = 'Practice worlds 1-3, generator sets 1-14, old generator sets 1-40; tested on worlds never seen (synthetic data)'
TIME_WINDOW = 'First 60% of each training world; tested on the later payments of worlds never seen (synthetic data)'


def rows():
    """The rows to register, built from the files the training and comparison scripts wrote."""
    info = json.loads((HERE / 'models' / 'model_info.json').read_text())
    out = [{
        'version': registry.version_of(info), 'algorithm': info['model'], 'trained_at': info['trained_at'],
        'data_window': WORLD_WINDOW, 'artifact_path': registry.artifact_of(registry.version_of(info)), 'is_active': True,
        'metrics': {'by_world': info['test_metrics'], 'cutoff': info['cutoff']},
    }]
    comparison, table = HERE / 'models' / 'comparison.json', HERE / 'evaluation_time_split.csv'
    if comparison.exists() and table.exists():
        decided = json.loads(comparison.read_text())
        with open(table, newline='', encoding='utf-8') as f:
            time_split = {r['Model']: {k: float(v) for k, v in r.items() if k != 'Model' and v} for r in csv.DictReader(f)}
        for name in ('Random Forest', 'XGBoost', 'Isolation Forest (no labels)'):
            algorithm = name.replace(' (no labels)', '')
            version = f"{algorithm}@{decided['compared_at']}"
            artifact = registry.artifact_of(version)  # compare.py saves none for the Isolation Forest: no probabilities
            out_row = {
                'version': version, 'algorithm': algorithm, 'trained_at': decided['compared_at'],
                'data_window': TIME_WINDOW, 'artifact_path': artifact if (HERE / artifact).exists() else None, 'is_active': False,
                'metrics': {'by_time': time_split[name], 'recommended': decided['recommended'] == algorithm},
            }
            out.append(out_row)
    return out


def main():
    con = pg8000.native.Connection(
        user=os.getenv('PG_USER'), password=os.getenv('PG_PASSWORD'), host=os.getenv('PG_HOST', 'localhost'),
        port=int(os.getenv('PG_PORT', '5432')), database=os.getenv('PG_DATABASE'))
    try:
        info = json.loads((HERE / 'models' / 'model_info.json').read_text())
        model_path, _ = registry.paths(registry.artifact_of(registry.version_of(info)))
        if not model_path.exists():  # a copy the next training run cannot overwrite, so rolling back works
            registry.save(joblib.load(HERE / registry.DEFAULT_ARTIFACT), info)
        for r in rows():
            con.run(
                'INSERT INTO model_versions (version, algorithm, trained_at, data_window, metrics, artifact_path, is_active) '
                'VALUES (:version, :algorithm, :trained_at, :data_window, CAST(:metrics AS jsonb), :artifact_path, '
                ':is_active AND NOT EXISTS (SELECT 1 FROM model_versions WHERE is_active)) '
                'ON CONFLICT (version) DO UPDATE SET metrics = EXCLUDED.metrics, data_window = EXCLUDED.data_window, '
                'artifact_path = COALESCE(EXCLUDED.artifact_path, model_versions.artifact_path)',
                **{**r, 'trained_at': datetime.fromisoformat(r['trained_at']), 'metrics': json.dumps(r['metrics'])})
            print('registered', r['version'])
    finally:
        con.close()


if __name__ == '__main__':
    main()
