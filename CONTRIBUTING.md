# Contributing to AccessCheck

First off, thank you for considering contributing to AccessCheck! It's people like you that make AccessCheck such a great tool.

## How can I contribute?

### Reporting Bugs
- Make sure you are using the latest version.
- Check if the issue has already been reported.
- Open a new issue with a clear title, description, and steps to reproduce.

### Suggesting Enhancements
- Open an issue describing the enhancement.
- Explain why this enhancement would be useful to most users.

### Pull Requests
1. Fork the repo and create your branch from `main`.
2. If you've added code that should be tested, add tests.
3. If you've changed APIs, update the documentation.
4. Ensure the test suite passes.
5. Make sure your code passes the linter.
6. Issue that pull request!

## Local Development Setup

### Backend
The backend is a FastAPI server using Playwright and an integration with LM Studio.
1. `cd backend`
2. `python3 -m venv .venv`
3. `source .venv/bin/activate`
4. `pip install -r requirements.txt`
5. `playwright install chromium`
6. `cp .env.example .env`
7. Start server: `uvicorn app.main:app --reload`

### Frontend
The frontend is a React + Vite application.
1. `cd frontend`
2. `npm install`
3. `cp .env.example .env` (if needed)
4. Start dev server: `npm run dev`

### AI Remediation
AccessCheck uses LM Studio for local, private AI models. For development:
- Install LM Studio
- Load `Llama-3.1-8B-Instruct` or similar model
- Start the LM Studio local server on port `1234`
