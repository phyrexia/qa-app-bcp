# QA-APPs — AI-Powered Mobile App Testing Console

Standalone app-testing platform that uses an LLM agent to analyze Android APKs, generate Maestro test flows, and execute them on an emulator.

## Architecture

```
QA-APPs/
├── backend/          Express + TypeScript API
│   └── src/
│       ├── agents/   LLM integration (app-tester)
│       ├── routes/   REST endpoints
│       └── shared/   Types & helpers
├── frontend/         React + Vite + Tailwind UI
│   └── src/
│       ├── components/
│       └── pages/
└── package.json      Root workspace scripts
```

## Prerequisites

| Tool | Version |
|------|---------|
| Node.js | ≥ 18 |
| Android Emulator | running |
| Maestro CLI | installed in PATH |
| OpenAI/Claude-compatible API key | set in `backend/.env` |

## Quick Start

```bash
# 1. Install all dependencies
npm install

# 2. Configure environment
cp backend/.env.example backend/.env   # then edit with your API key

# 3. Start both backend (port 3004) and frontend (port 5174)
npm run dev
```

## Environment Variables (`backend/.env`)

| Variable | Description |
|----------|-------------|
| `PORT` | Backend port (default: 3004) |
| `LLM_BASE_URL` | OpenAI-compatible endpoint |
| `LLM_API_KEY` | API key for the LLM |
| `LLM_MODEL` | Model name (e.g. `gpt-4o`) |
| `ANDROID_SDK_ROOT` | Path to Android SDK |

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/apps/:packageId/analyze` | Analyze installed app via adb |
| `POST` | `/api/apps/:packageId/generate` | Generate Maestro test flows |
| `POST` | `/api/flows/execute` | Execute a single flow on emulator |
| `POST` | `/api/sessions` | Start full test session |
| `GET`  | `/api/sessions` | List all sessions |
| `GET`  | `/api/sessions/:id` | Get session detail |

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start backend + frontend concurrently |
| `npm run dev:backend` | Start backend only |
| `npm run dev:frontend` | Start frontend only |
