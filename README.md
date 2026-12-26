> **Licensing update (31 October 2026):** The current policy requires prior written permission for reuse and a separate agreement for AI training. See [LICENSE](LICENSE). Earlier grants remain valid for previously licensed material; [LICENSE.previous](LICENSE.previous) preserves those terms. Any older license descriptions below describe the previous policy. Contact [ei@nsisong.com](mailto:ei@nsisong.com).

# The Nsisong Medical Device Monitoring and Alert System

MedicMonitor shows the state of medical devices such as heart monitors and infusion pumps, keeps a log of their faults, and sends an email when a device goes into fault. It runs at [medicmonitor.nsisong.com](https://medicmonitor.nsisong.com/).

The readings on the site are simulated. It is not connected to real devices.

## Pages

- **Devices** (`/`): every device with its state, latest readings and last 100 readings. Devices in fault come first.
- **One device** (`/device/device_1`): heart rate and infusion rate over time, with fault periods shaded.
- **Fault log** (`/faults`): back-to-back fault readings from one device count as one fault.

## Two versions of the app

| | Live site | Flask app |
| --- | --- | --- |
| Code | `worker/` | `app/` |
| Runs on | Cloudflare Workers | Any machine with Python |
| Database | Cloudflare D1 | PostgreSQL |

Both show the same pages and share `static/`. The rules for faults, charts and incoming readings are in `worker/src/data.js` and `worker/src/pages.js` for the live site, and in `app/monitoring.py` for Flask. Change them together.

## Run the Flask app

```bash
python -m venv venv
venv/bin/pip install -r requirements.txt
cp .env-example .env        # then fill in the database address
venv/bin/python init_db.py  # creates or updates the tables and loads the simulated readings
venv/bin/python run.py
```

## Run and deploy the live site

```bash
cd worker
npm install
npx wrangler d1 execute medicmonitor-db --local --file schema.sql
npm run dev
npm run deploy
```

## Send readings

```bash
curl https://medicmonitor.nsisong.com/api/readings \
  -H "Authorization: Bearer $INGEST_TOKEN" \
  -d '{"device_id": "device_1", "heart_rate": 72, "infusion_rate": 2.5, "status": "OK"}'
```

`status` is `OK` or `FAULT`. `timestamp` is optional and is read as UTC unless it names a time zone.

Readings are refused until a token is set: `npx wrangler secret put INGEST_TOKEN` for the live site, or `INGEST_TOKEN` in `.env` for Flask.

## Fault emails

One email goes out when a device changes from OK to fault, not one for every fault reading.

- **Flask:** fill in the five email settings in `.env`.
- **Live site:** set up a sending domain in Cloudflare Email Service, add a `send_email` binding named `EMAIL` to `worker/wrangler.jsonc`, and set `ALERT_FROM` and `ALERT_TO`.

## Tests

```bash
venv/bin/python -m unittest discover -s tests -t . -p "*test*.py"
cd worker && npm test
```
