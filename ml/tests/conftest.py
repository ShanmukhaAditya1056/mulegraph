import os
import sys
from pathlib import Path

os.environ['MODEL_REFRESH_SECONDS'] = '0'  # tests never read a real model registry
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
