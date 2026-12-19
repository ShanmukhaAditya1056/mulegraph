"""Saved model files that an Admin can promote (models/registry/, not committed: compare.py and register.py rebuild them).

Each version is two files that are never overwritten: <name>.joblib (the model) and <name>.json (its cut-off,
test results and feature importances).
"""
import json
import re
from pathlib import Path

import joblib

HERE = Path(__file__).parent
MODELS = HERE / 'models'
DEFAULT_ARTIFACT = 'models/mule_model.joblib'  # what train.py writes


def version_of(info: dict) -> str:
    return f"{info['model']}@{info['trained_at']}"


def artifact_of(version: str) -> str:
    """'Random Forest@2026-12-10T13:59:56' -> 'models/registry/random-forest-2026-12-10t13-59-56.joblib'"""
    return f"models/registry/{re.sub(r'[^a-z0-9]+', '-', version.lower()).strip('-')}.joblib"


def paths(artifact: str) -> tuple[Path, Path]:
    """The model file and its info file. Only files under models/ are allowed: loading a joblib file runs code."""
    model = (HERE / artifact).resolve()
    if not model.is_relative_to(MODELS.resolve()):
        raise ValueError('The model file must be inside models/')
    return model, MODELS / 'model_info.json' if artifact == DEFAULT_ARTIFACT else model.with_suffix('.json')


def save(model, info: dict) -> str:
    artifact = artifact_of(version_of(info))
    model_path, info_path = paths(artifact)
    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, model_path)
    info_path.write_text(json.dumps(info, indent=2))
    return artifact
