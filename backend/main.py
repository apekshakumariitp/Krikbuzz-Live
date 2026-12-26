
import asyncio
import sqlite3
import random
import os
import time

from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from groq import Groq

from fastapi import (
    FastAPI,
    WebSocket,
    WebSocketDisconnect,
    HTTPException,
    Depends
)
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from auth import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user
)


# ==========================================
# CONFIGURATION
# ==========================================

BASE_DIR = Path(__file__).parent
DB_PATH = BASE_DIR / "krikbuzz.db"

load_dotenv(BASE_DIR / ".env")

GROQ_API_KEY = os.getenv("GROQ_API_KEY")

groq_client = (
    Groq(api_key=GROQ_API_KEY)
    if GROQ_API_KEY and GROQ_API_KEY.strip()
    else None
)

AI_MODEL = "openai/gpt-oss-20b"

clients = set()
broadcast_lock = asyncio.Lock()
simulator_task = None

# Chat rate limiting
chat_timestamps = defaultdict(list)


# ==========================================
# DATABASE
# ==========================================

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def initialize_database():

    conn = get_db()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS balls (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            match_id TEXT NOT NULL,
            innings INTEGER NOT NULL,
            over_number INTEGER NOT NULL,
            ball_number INTEGER NOT NULL,
            runs INTEGER NOT NULL,
            wicket INTEGER NOT NULL,
            total_runs INTEGER NOT NULL,
            total_wickets INTEGER NOT NULL,
            legal_balls INTEGER NOT NULL,
            commentary TEXT NOT NULL
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS predictions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            match_id TEXT NOT NULL,
            innings INTEGER NOT NULL,
            over_number INTEGER NOT NULL,
            bucket TEXT NOT NULL,
            points INTEGER DEFAULT 0,
            status TEXT DEFAULT 'pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            UNIQUE (user_id, match_id, innings, over_number)
        )
    """)

    # Fan chat
    conn.execute("""
        CREATE TABLE IF NOT EXISTS chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            match_id TEXT NOT NULL,
            text TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    """)

    conn.commit()
    conn.close()


# ==========================================
# GROQ AI HELPER
# ==========================================

def ask_groq(system_prompt, user_prompt):

    if not groq_client:
        return None

    try:

        response = groq_client.chat.completions.create(
            model=AI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": system_prompt
                },
                {
                    "role": "user",
                    "content": user_prompt
                }
            ],
            temperature=0.5,
            max_tokens=180
        )

        return response.choices[0].message.content.strip()

    except Exception as error:

        print("Groq AI error:", error)
        return None


async def ask_groq_async(system_prompt, user_prompt):

    try:

        return await asyncio.wait_for(
            asyncio.to_thread(
                ask_groq,
                system_prompt,
                user_prompt
            ),
            timeout=4
        )

    except Exception as error:

        print("AI request failed:", error)
        return None


# ==========================================
# PREDICTION SCORING
# ==========================================

def settle_completed_over(conn, match_id, innings, over_number):

    balls = conn.execute("""
        SELECT runs, total_wickets
        FROM balls
        WHERE match_id = ?
          AND innings = ?
          AND over_number = ?
        ORDER BY seq ASC
    """, (match_id, innings, over_number)).fetchall()

    if not balls:
        return

    over_complete = (
        len(balls) >= 6
        or balls[-1]["total_wickets"] >= 10
    )

    if not over_complete:
        return

    actual_runs = sum(ball["runs"] for ball in balls)

    buckets = ["0-5", "6-10", "11+"]

    if actual_runs <= 5:
        actual_index = 0
    elif actual_runs <= 10:
        actual_index = 1
    else:
        actual_index = 2

    predictions = conn.execute("""
        SELECT id, bucket
        FROM predictions
        WHERE match_id = ?
          AND innings = ?
          AND over_number = ?
          AND status = 'pending'
    """, (match_id, innings, over_number)).fetchall()

    for prediction in predictions:

        if prediction["bucket"] not in buckets:
            continue

        predicted_index = buckets.index(
            prediction["bucket"]
        )

        difference = abs(
            predicted_index - actual_index
        )

        if difference == 0:
            points = 10
        elif difference == 1:
            points = 3
        else:
            points = 0

        conn.execute("""
            UPDATE predictions
            SET points = ?,
                status = 'scored'
            WHERE id = ?
        """, (points, prediction["id"]))


# ==========================================
# LIVE SCORE
# ==========================================

def get_latest_score():

    conn = get_db()

    row = conn.execute("""
        SELECT *
        FROM balls
        WHERE match_id = 'demo'
        ORDER BY seq DESC
        LIMIT 1
    """).fetchone()

    conn.close()

    return dict(row) if row else None


# ==========================================
# BALL SIMULATOR
# ==========================================

def generate_ball():

    conn = get_db()

    try:
        previous = conn.execute("""
            SELECT *
            FROM balls
            WHERE match_id = 'demo'
            ORDER BY seq DESC
            LIMIT 1
        """).fetchone()

        if previous:
            innings = previous["innings"]
            legal_balls = previous["legal_balls"]
            total_runs = previous["total_runs"]
            total_wickets = previous["total_wickets"]

            # Check whether the previous innings is complete
            if legal_balls >= 120 or total_wickets >= 10:
                innings += 1
                legal_balls = 0
                total_runs = 0
                total_wickets = 0

        else:
            innings = 1
            legal_balls = 0
            total_runs = 0
            total_wickets = 0

     

        runs = random.choices(
            [0, 1, 2, 3, 4, 6],
            weights=[25, 35, 12, 3, 17, 8]
        )[0]

        wicket = (
            1 if random.random() < 0.055
            and total_wickets < 10 else 0
        )

        if wicket:
            runs = 0

        total_runs += runs
        total_wickets += wicket
        legal_balls += 1

        over_number = (legal_balls - 1) // 6
        ball_number = ((legal_balls - 1) % 6) + 1

        if wicket:
            commentary = "WICKET! The batter is dismissed!"
        elif runs == 4:
            commentary = "FOUR! A beautiful boundary!"
        elif runs == 6:
            commentary = "SIX! That is huge!"
        elif runs == 0:
            commentary = "Dot ball. Excellent bowling."
        else:
            commentary = f"{runs} run(s) taken."

        cursor = conn.execute("""
            INSERT INTO balls (
                match_id,
                innings,
                over_number,
                ball_number,
                runs,
                wicket,
                total_runs,
                total_wickets,
                legal_balls,
                commentary
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            "demo",
            innings,
            over_number,
            ball_number,
            runs,
            wicket,
            total_runs,
            total_wickets,
            legal_balls,
            commentary
        ))

        seq = cursor.lastrowid

        if ball_number == 6 or total_wickets >= 10 or legal_balls >= 120:
            settle_completed_over(
                conn,
                "demo",
                innings,
                over_number
            )

        conn.commit()

        row = conn.execute("""
            SELECT *
            FROM balls
            WHERE seq = ?
        """, (seq,)).fetchone()

        return dict(row)

    finally:
        conn.close()


# ==========================================
# AI BALL COMMENTARY
# ==========================================

async def generate_ai_commentary(ball):

    if not groq_client:
        return ball

    prompt = f"""
    Cricket match: India vs Australia.

    Innings: {ball['innings']}
    Runs on this ball: {ball['runs']}
    Wicket: {ball['wicket']}
    Current innings score: {ball['total_runs']}/{ball['total_wickets']}
    Over: {ball['over_number']}.{ball['ball_number']}

    Write one short, exciting live cricket commentary sentence.
    Do not invent player names or match events.
    """

    commentary = await ask_groq_async(
        "You are a professional live cricket commentator. "
        "Use only the supplied match facts.",
        prompt
    )

    if commentary:
        conn = get_db()

        try:
            conn.execute("""
                UPDATE balls
                SET commentary = ?
                WHERE seq = ?
            """, (commentary, ball["seq"]))

            conn.commit()

            ball["commentary"] = commentary

        finally:
            conn.close()

    return ball


# ==========================================
# WEBSOCKET BROADCAST
# ==========================================

async def broadcast_ball(ball):

    disconnected = []

    for ws in list(clients):
        try:
            await ws.send_json({
                "type": "ball",
                **ball
            })

        except Exception:
            disconnected.append(ws)

    for ws in disconnected:
        clients.discard(ws)


# ==========================================
# LIVE SIMULATOR LOOP
# ==========================================

async def run_simulator():

    while True:

        await asyncio.sleep(3)

        async with broadcast_lock:

            ball = generate_ball()

            if ball is None:
                continue

            # Generate AI commentary every 10 balls
            if ball["seq"] % 10 == 0:
                ball = await generate_ai_commentary(ball)

            # Broadcast every ball
            await broadcast_ball(ball)

# ==========================================
# APPLICATION LIFESPAN
# ==========================================

@asynccontextmanager
async def lifespan(app: FastAPI):

    global simulator_task

    initialize_database()

    if groq_client:
        print("Groq AI connected successfully.")
    else:
        print("Groq API key missing. Using fallback commentary.")

    simulator_task = asyncio.create_task(
        run_simulator()
    )

    yield

    simulator_task.cancel()

    try:
        await simulator_task
    except asyncio.CancelledError:
        pass


# ==========================================
# FASTAPI APPLICATION
# ==========================================

app = FastAPI(
    title="Krikbuzz Live API",
    description="Live Cricket Match Centre with Groq AI",
    version="2.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


# ==========================================
# HEALTH API
# ==========================================

@app.get("/api/health")
def health():
    return {"status": "ok"}


# ==========================================
# REQUEST MODELS
# ==========================================

class SignupRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class PredictionRequest(BaseModel):
    innings: int
    over: int
    bucket: str


class ChatRequest(BaseModel):
    text: str


class AskRequest(BaseModel):
    question: str


# ==========================================
# USER SIGNUP
# ==========================================

@app.post("/api/auth/signup")
def signup(data: SignupRequest):

    name = data.name.strip()
    email = data.email.strip().lower()

    if not name or len(name) > 100:
        raise HTTPException(400, "Enter a valid name")

    if "@" not in email or len(email) > 254:
        raise HTTPException(400, "Enter a valid email")

    if len(data.password) < 8:
        raise HTTPException(
            400,
            "Password must contain at least 8 characters"
        )

    conn = get_db()

    try:

        existing = conn.execute("""
            SELECT id FROM users WHERE email = ?
        """, (email,)).fetchone()

        if existing:
            raise HTTPException(409, "Email already registered")

        hashed_password = hash_password(data.password)

        cursor = conn.execute("""
            INSERT INTO users (name, email, password)
            VALUES (?, ?, ?)
        """, (name, email, hashed_password))

        user_id = cursor.lastrowid

        conn.commit()

        token = create_access_token(user_id)

        return {
            "access_token": token,
            "token_type": "bearer",
            "user": {
                "id": user_id,
                "name": name,
                "email": email,
                "role": "user"
            }
        }

    finally:
        conn.close()


# ==========================================
# USER LOGIN
# ==========================================

@app.post("/api/auth/login")
def login(data: LoginRequest):

    email = data.email.strip().lower()

    conn = get_db()

    try:

        user = conn.execute("""
            SELECT * FROM users WHERE email = ?
        """, (email,)).fetchone()

        if not user or not verify_password(
            data.password,
            user["password"]
        ):
            raise HTTPException(
                401,
                "Incorrect email or password"
            )

        token = create_access_token(
            user["id"],
            user["role"]
        )

        return {
            "access_token": token,
            "token_type": "bearer",
            "user": {
                "id": user["id"],
                "name": user["name"],
                "email": user["email"],
                "role": user["role"]
            }
        }

    finally:
        conn.close()


# ==========================================
# USER PROFILE
# ==========================================

@app.get("/api/auth/me")
def get_profile(
    current_user: dict = Depends(get_current_user)
):

    conn = get_db()

    try:

        user = conn.execute("""
            SELECT id, name, email, role
            FROM users
            WHERE id = ?
        """, (current_user["id"],)).fetchone()

        if not user:
            raise HTTPException(404, "User not found")

        return {"user": dict(user)}

    finally:
        conn.close()


# ==========================================
# PREDICTIONS
# ==========================================

@app.post("/api/matches/{match_id}/predictions")
def submit_prediction(
    match_id: str,
    prediction: PredictionRequest,
    current_user: dict = Depends(get_current_user)
):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    if prediction.innings < 1 or prediction.over < 0:
        raise HTTPException(400, "Invalid innings or over")

    if prediction.bucket not in ["0-5", "6-10", "11+"]:
        raise HTTPException(400, "Invalid prediction bucket")

    conn = get_db()

    try:

        started = conn.execute("""
            SELECT 1
            FROM balls
            WHERE match_id = ?
              AND innings = ?
              AND over_number = ?
            LIMIT 1
        """, (
            match_id,
            prediction.innings,
            prediction.over
        )).fetchone()

        if started:
            raise HTTPException(
                400,
                "Predictions are locked. This over has already started."
            )

        conn.execute("""
            INSERT INTO predictions (
                user_id, match_id, innings, over_number, bucket
            )
            VALUES (?, ?, ?, ?, ?)
        """, (
            current_user["id"],
            match_id,
            prediction.innings,
            prediction.over,
            prediction.bucket
        ))

        conn.commit()

        return {
            "message": "Prediction submitted successfully",
            "innings": prediction.innings,
            "over": prediction.over,
            "bucket": prediction.bucket
        }

    except sqlite3.IntegrityError:
        raise HTTPException(
            409,
            "You have already submitted a prediction for this over."
        )

    finally:
        conn.close()


# ==========================================
# LEADERBOARD
# ==========================================

@app.get("/api/matches/{match_id}/leaderboard")
def get_leaderboard(match_id: str):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    conn = get_db()

    try:

        rows = conn.execute("""
            SELECT
                users.id AS user_id,
                users.name AS name,
                COALESCE(SUM(predictions.points), 0) AS points,
                COUNT(predictions.id) AS total_predictions
            FROM users
            LEFT JOIN predictions
                ON users.id = predictions.user_id
                AND predictions.match_id = ?
            GROUP BY users.id, users.name
            ORDER BY points DESC,
                     total_predictions DESC,
                     users.name ASC
        """, (match_id,)).fetchall()

        return {
            "leaderboard": [dict(row) for row in rows]
        }

    finally:
        conn.close()


# ==========================================
# MATCHES
# ==========================================

@app.get("/api/matches")
def get_matches():

    return {
        "matches": [{
            "id": "demo",
            "name": "India vs Australia",
            "status": "live",
            "score": get_latest_score()
        }]
    }


# ==========================================
# BALL HISTORY
# ==========================================

@app.get("/api/matches/{match_id}/balls")
def get_balls(match_id: str, since: int = 0):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    conn = get_db()

    try:

        rows = conn.execute("""
            SELECT *
            FROM balls
            WHERE match_id = ? AND seq > ?
            ORDER BY seq ASC
        """, (match_id, since)).fetchall()

        return {"balls": [dict(row) for row in rows]}

    finally:
        conn.close()


# ==========================================
# FAN CHAT HISTORY
# ==========================================

@app.get("/api/matches/{match_id}/chat")
def get_chat_history(
    match_id: str,
    current_user: dict = Depends(get_current_user)
):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    conn = get_db()

    try:

        rows = conn.execute("""
            SELECT
                chat_messages.id,
                chat_messages.text,
                chat_messages.created_at,
                users.name
            FROM chat_messages
            JOIN users ON users.id = chat_messages.user_id
            WHERE chat_messages.match_id = ?
            ORDER BY chat_messages.id DESC
            LIMIT 50
        """, (match_id,)).fetchall()

        return {
            "messages": [dict(row) for row in reversed(rows)]
        }

    finally:
        conn.close()


# ==========================================
# FAN CHAT WITH AI MODERATION
# ==========================================

@app.post("/api/matches/{match_id}/chat")
async def send_chat_message(
    match_id: str,
    data: ChatRequest,
    current_user: dict = Depends(get_current_user)
):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    message = data.text.strip()

    if not message or len(message) > 500:
        raise HTTPException(
            400,
            "Message must contain between 1 and 500 characters."
        )

    # Rate limit: 5 messages in 10 seconds per user
    now = time.time()
    user_id = current_user["id"]

    chat_timestamps[user_id] = [
        timestamp
        for timestamp in chat_timestamps[user_id]
        if now - timestamp < 10
    ]

    if len(chat_timestamps[user_id]) >= 5:
        raise HTTPException(
            429,
            "Too many messages. Please wait before sending again."
        )

    # AI moderation
    if groq_client:

        moderation = await ask_groq_async(
            "You moderate a public cricket fan chat. "
            "Return only ALLOW or BLOCK. "
            "BLOCK hateful, abusive, threatening, sexually explicit "
            "or seriously harmful content. "
            "ALLOW normal cricket discussion and friendly banter.",
            message
        )

        if moderation is None:
            raise HTTPException(
                503,
                "Chat moderation is temporarily unavailable. Try again."
            )

        if "ALLOW" not in moderation.upper():
            raise HTTPException(
                422,
                "Your message was blocked by AI moderation."
            )

    else:

        blocked_words = [
            "kill yourself",
            "racial slur",
            "i will hurt you"
        ]

        if any(word in message.lower() for word in blocked_words):
            raise HTTPException(
                422,
                "Your message was blocked by moderation."
            )

    chat_timestamps[user_id].append(now)

    conn = get_db()

    try:

        cursor = conn.execute("""
            INSERT INTO chat_messages (
                user_id, match_id, text
            )
            VALUES (?, ?, ?)
        """, (user_id, match_id, message))

        conn.commit()

        return {
            "message": "Message sent successfully",
            "chat": {
                "id": cursor.lastrowid,
                "user_id": user_id,
                "name": current_user.get("name", "Fan"),
                "text": message
            }
        }

    finally:
        conn.close()


# ==========================================
# ASK THE MATCH - GROQ AI
# ==========================================

@app.post("/api/matches/{match_id}/ask")
async def ask_the_match(
    match_id: str,
    data: AskRequest,
    current_user: dict = Depends(get_current_user)
):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    question = data.question.strip()

    if not question or len(question) > 500:
        raise HTTPException(
            400,
            "Question must contain between 1 and 500 characters."
        )

    if not groq_client:
        raise HTTPException(
            503,
            "AI is not configured. Please check the Groq API key."
        )

    conn = get_db()

    try:

        latest = conn.execute("""
            SELECT *
            FROM balls
            WHERE match_id = ?
            ORDER BY seq DESC
            LIMIT 1
        """, (match_id,)).fetchone()

        recent_balls = conn.execute("""
            SELECT
                over_number,
                ball_number,
                runs,
                wicket,
                total_runs,
                total_wickets,
                commentary
            FROM balls
            WHERE match_id = ?
            ORDER BY seq DESC
            LIMIT 10
        """, (match_id,)).fetchall()

    finally:
        conn.close()

    if not latest:
        match_context = "No ball has been recorded yet."
    else:
        match_context = f"""
        Match: India vs Australia
        Current score: {latest['total_runs']}/{latest['total_wickets']}
        Overs completed/underway: {latest['over_number']}.{latest['ball_number']}
        Recent balls:
        """

        for ball in reversed(recent_balls):
            match_context += (
                f"\nOver {ball['over_number']}.{ball['ball_number']}: "
                f"{ball['runs']} runs, wicket={ball['wicket']}. "
                f"Commentary: {ball['commentary']}"
            )

    answer = await ask_groq_async(
        "You are Krikbuzz AI, a helpful cricket match assistant. "
        "Answer using ONLY the supplied match context. "
        "Do not invent player names, statistics, or events. "
        "If the context does not contain the answer, say so clearly. "
        "Keep answers concise and easy to understand.",
        f"MATCH CONTEXT:\n{match_context}\n\nQUESTION:\n{question}"
    )

    if not answer:
        raise HTTPException(
            503,
            "AI is temporarily unavailable. Please try again."
        )

    return {
        "question": question,
        "answer": answer
    }


# ==========================================
# ADMIN SIMULATE ENDPOINT
# ==========================================

@app.post("/api/matches/{match_id}/simulate")
async def admin_simulate(
    match_id: str,
    current_user: dict = Depends(get_current_user)
):

    if match_id != "demo":
        raise HTTPException(404, "Match not found")

    if current_user.get("role") != "admin":
        raise HTTPException(
            403,
            "Only administrators can simulate a ball."
        )

    async with broadcast_lock:

        ball = generate_ball()
        ball = await generate_ai_commentary(ball)
        await broadcast_ball(ball)

    return {
        "message": "Ball simulated successfully",
        "ball": ball
    }


# ==========================================
# WEBSOCKET LIVE UPDATES
# ==========================================

@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    matchId: str = "demo",
    since: int = 0
):

    if matchId != "demo":
        await websocket.close(code=1008)
        return

    await websocket.accept()

    try:

        async with broadcast_lock:

            conn = get_db()

            try:

                missed = conn.execute("""
                    SELECT *
                    FROM balls
                    WHERE match_id = ?
                      AND seq > ?
                    ORDER BY seq ASC
                """, (matchId, since)).fetchall()

            finally:
                conn.close()

            for row in missed:
                await websocket.send_json({
                    "type": "ball",
                    **dict(row)
                })

            clients.add(websocket)

        while True:
            await websocket.receive_text()

    except WebSocketDisconnect:
        clients.discard(websocket)

    except Exception as error:
        print("WebSocket error:", error)
        clients.discard(websocket)
