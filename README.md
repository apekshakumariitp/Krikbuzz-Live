# Krikbuzz Live – Live Cricket Match Centre with AI

A mobile-friendly, real-time cricket match centre featuring live scores, ball-by-ball updates, fan predictions, leaderboard, fan chat, and AI-powered match assistance.

## Live Demo

- **Frontend:** https://frontend-one-mu-zwnaj4ztw2.vercel.app/
- **Backend API:** https://krikbuzz-live-2-hbk5.onrender.com
- **API Documentation:** https://krikbuzz-live-2-hbk5.onrender.com/docs
- **Health Check:** https://krikbuzz-live-2-hbk5.onrender.com/api/health

## Features

- Live cricket scoreboard.
- Ball-by-ball updates using WebSockets.
- Persistent ball history with sequence numbers.
- User registration and login using JWT authentication.
- Password hashing.
- Over-based fan predictions.
- Prediction scoring and leaderboard.
- Fan chat with message rate limiting.
- AI-assisted chat moderation.
- Ask the Match AI assistant.
- Automatic cricket match simulator.
- Responsive React frontend.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite, JavaScript |
| Backend | Python, FastAPI |
| Database | SQLite |
| Authentication | JWT, Argon2 password hashing |
| Real-time communication | WebSocket |
| AI provider | Groq API |
| Deployment | Vercel and Render |
| API documentation | FastAPI Swagger |

## Project Structure

```text
Krikbuzz-Live/
│
├── backend/
│   ├── main.py
│   ├── auth.py
│   ├── database.py
│   ├── models.py
│   ├── simulator.py
│   ├── requirements.txt
│   └── test_websocket.py
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── App.css
│   │   └── main.jsx
│   ├── package.json
│   └── index.html
│
├── .gitignore
└── README.md
```

## Architecture

```mermaid
flowchart TD
    A[React Frontend] --> B[FastAPI Backend]
    A <-->|WebSocket| B

    B --> C[Authentication]
    B --> D[Match API]
    B --> E[Prediction API]
    B --> F[Fan Chat API]
    B --> G[Ask the Match API]

    C --> H[(SQLite Database)]
    D --> H
    E --> H
    F --> H
    G --> H

    B --> I[Match Simulator]
    I --> H
    I --> J[WebSocket Broadcast]

    G --> K[Groq AI]
    F --> K
    I --> K
```

## Database Design

The application uses SQLite with the following tables:

### users
- id
- name
- email
- password
- role
- created_at

### balls
- seq
- match_id
- innings
- over_number
- ball_number
- runs
- wicket
- total_runs
- total_wickets
- legal_balls
- commentary

### predictions
- id
- user_id
- match_id
- innings
- over_number
- bucket
- points
- status
- created_at

### chat_messages
- id
- user_id
- match_id
- text
- created_at

## Local Setup

### Requirements

- Python 3.11 or later
- Node.js and npm
- Git

### 1. Clone the repository

```bash
git clone https://github.com/apekshakumariitp/Krikbuzz-Live.git
cd Krikbuzz-Live
```

### 2. Backend setup

```bash
cd backend
python -m venv venv
```

Activate the environment on Windows:

```powershell
.\venv\Scripts\Activate.ps1
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Create the environment file:

```powershell
Copy-Item .env.example .env
```

Add your own credentials to `.env`.

Start the backend:

```bash
python -m uvicorn main:app --reload --port 8000
```

Backend: http://127.0.0.1:8000

Swagger: http://127.0.0.1:8000/docs

### 3. Frontend setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Frontend: http://localhost:5173

## Environment Variables

Never commit `.env` or real API keys.

Required production configuration:

- `GROQ_API_KEY` – Groq API key.
- `JWT_SECRET_KEY` – strong, private JWT signing secret.

See `.env.example` for placeholder values.

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/auth/signup` | User registration |
| POST | `/api/auth/login` | User login |
| GET | `/api/auth/me` | Authenticated user profile |
| GET | `/api/matches` | List matches |
| GET | `/api/matches/:id/balls?since=:seq` | Retrieve ball history |
| POST | `/api/matches/:id/predictions` | Submit prediction |
| GET | `/api/matches/:id/leaderboard` | View leaderboard |
| GET | `/api/matches/:id/chat` | Retrieve chat history |
| POST | `/api/matches/:id/chat` | Send chat message |
| POST | `/api/matches/:id/ask` | Ask the Match AI |
| POST | `/api/matches/:id/simulate` | Admin-only ball simulation |
| WebSocket | `/ws?matchId=:id&since=:seq` | Real-time ball updates |

Authentication uses the Bearer token returned by the login and signup endpoints.

## AI Integration

Groq is used for AI-powered functionality.

Current AI use cases:

1. Ask the Match – answers questions using available match context.
2. Chat moderation – evaluates fan messages.
3. Ball commentary – generates cricket commentary from ball information.

The model currently configured in the source is `openai/gpt-oss-20b`.

**Usage limitation:** The Groq Free plan has request limits. When the limit is exhausted, AI requests may temporarily fail. The application should handle this gracefully.

AI responses are instructed to use supplied match information and avoid inventing player names, scores, or statistics.

## Prediction Scoring

Fans predict the number of runs scored in an over.

| Prediction | Points |
|---|---:|
| Exact bucket | 10 |
| Adjacent bucket | 3 |
| Incorrect bucket | 0 |

Available buckets:

- `0-5`
- `6-10`
- `11+`

Predictions are locked when the selected over starts. A user can submit only one prediction per match, innings and over.

## Testing and Verification

Previously verified during development:

- Backend health endpoint.
- Swagger API documentation.
- User signup and login flow.
- Match listing.
- Ball sequence progression.
- WebSocket connection.
- WebSocket reconnect and missed-ball replay.
- Prediction submission and scoring.
- Leaderboard response.

Additional verification required before final submission:

- AI responses after quota reset.
- Every-ball AI commentary requirement.
- Chat moderation and rate limiting.
- Admin authorization.
- Secret scanning and deployment configuration.
- Frontend loading, error and empty states.

## Logging

Backend logs include:

- Application startup.
- Groq connection status.
- AI request failures.
- WebSocket connection and disconnection events.
- HTTP request status codes.

Do not log passwords, JWT tokens, API keys, or other credentials.

## Engineering Trade-offs

- SQLite provides simple persistent storage for the demo but is not intended for high-concurrency production workloads.
- The match simulator provides continuously changing demonstration data instead of a third-party live cricket feed.
- WebSockets provide low-latency score updates and sequence-based replay.
- Groq provides AI capabilities without requiring a paid AI subscription, subject to free-tier limits.
- A single backend instance is used for the current deployment; multi-instance fanout would require shared messaging infrastructure such as Redis.

## Current Project Status

The frontend and backend have been deployed using Vercel and Render.

The health endpoint and Swagger documentation have been verified.

Some AI and full requirement-compliance checks remain pending. See the testing section before treating every requirement as complete.

## Author

Developed as a full-stack live cricket application project.
