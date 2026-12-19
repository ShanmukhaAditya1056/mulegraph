FROM python:3.13-slim
WORKDIR /app
# One thread per process: several service copies at once, each with its own BLAS threads, slow each other down.
ENV OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY features.py main.py drift.py registry.py ./
COPY models ./models
COPY evaluation_metrics.csv ./
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
