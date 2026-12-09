# Spendly

Personal expense tracker made for Google Cloud Programming (Project 4).

## Architecture

```
Browser (HTML/CSS/JS) → Flask API on Cloud Run (Python) → Firestore
iPhone Shortcut ──────→ Flask API
```

Login uses Firebase Authentication.

## Features

- Add, edit and delete expenses
- Monthly total, budget and daily average
- History with calendar and search
- Spending by category
- Card text message reader
- CSV export
- iPhone Shortcut quick add (double-tap the back of the phone)
- Input validation and error handling on the server

## Files

| File | Description |
| --- | --- |
| main.py | Flask routes |
| checks.py | Input validation and card message reader |
| store.py | Firestore functions |
| test_api.py | Tests |
| billing/main.py | Cloud Function that turns off billing when the budget is reached |
| index.html, style.css, app.js | Web app |

## Run locally

```
pip install -r requirements.txt
python main.py
```

## Test

```
pip install pytest
python -m pytest
```

## Deploy

Pushing to `main` deploys automatically:

- Web app: GitHub Pages
- API: Cloud Build trigger → Cloud Run

Manual deploy (if needed):

```
gcloud run deploy spendly --source . --region asia-northeast3 --allow-unauthenticated --min-instances 0 --max-instances 1 --memory 512Mi
```

Live: https://spendly-580022931060.asia-northeast3.run.app
