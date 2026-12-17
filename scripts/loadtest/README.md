# Load test: payment to alert

Needs the stack running (`docker compose up`, or API + worker + ML + Redis by hand) and the ingest key.

```
docker run --rm -i --add-host=host.docker.internal:host-gateway grafana/k6 run \
  -e URL=http://host.docker.internal:5000 -e KEY=$INGEST_API_KEY -e RATE=20 -e DURATION=5m -e RUN=lt1 - < scripts/loadtest/ingest.k6.js
cd api && npx ts-node scripts/latencyReport.ts lt1
```

The report counts payments sent and scored, lost events (sent but never scored), and the p50/p95/p99 time from the API accepting a payment to its score being saved and to the alert event being published. It does not include the Socket.IO hop to a browser.
