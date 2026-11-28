# Meeting Momentum

Team meeting records, reviewed transcripts, action items, summaries, and reminders.

Start with the [User Guide](USER_GUIDE.md) for prerequisites, Setup/Teardown, app instructions, screenshots, architecture, and troubleshooting. See [Attribution](ATTRIBUTION.md) for dependency notices and AI development assistance.

- Frontend: `index.html`, `main.js`, `auth.js`
- Backend: `lambda/`
- Infrastructure: `infrastructure/`
- Database and samples: `schema.sql`, `seed.sql`, `Recording.m4a`
- Automation: `.github/workflows/setup.yml`, `.github/workflows/teardown.yml`
- Tests: `tests/`

Run local checks with `node --test tests/*.test.cjs` and, with boto3 installed, `python -m unittest discover -s tests -p "test_*.py"`. AWS acceptance tests are separate from these mocked tests.
