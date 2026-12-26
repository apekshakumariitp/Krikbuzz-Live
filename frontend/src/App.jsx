

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Trophy,
  MessageCircle,
  Brain,
  Target,
  LogIn,
  LogOut,
  User,
  RefreshCw,
  Send
} from "lucide-react";
import "./App.css";

const API = "https://krikbuzz-live-2-hbk5.onrender.com";

function App() {
  const [balls, setBalls] = useState([]);
  const [connection, setConnection] = useState("Connecting");
  const [activeTab, setActiveTab] = useState("Live");

  const [authMode, setAuthMode] = useState(null);
  const [user, setUser] = useState(null);
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: ""
  });
  const [authMessage, setAuthMessage] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [predictionBucket, setPredictionBucket] = useState("");
  const [predictionMessage, setPredictionMessage] = useState("");
  const [predictionLoading, setPredictionLoading] = useState(false);

  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState("");

  // Fan Chat
  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState("");

  // Ask AI
  const [question, setQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");

  const [error, setError] = useState("");
  const lastSeq = useRef(0);

  const token = () => localStorage.getItem("krikbuzz_token");

  const panelStyle = {
    background: "rgba(255,255,255,0.03)",
    border: "1px solid rgba(255,255,255,0.09)",
    borderRadius: "14px",
    padding: "22px",
    marginTop: "18px"
  };

  const actionButtonStyle = {
    padding: "11px 18px",
    borderRadius: "8px",
    border: "none",
    cursor: "pointer",
    fontWeight: "600",
    background: "#a3e635",
    color: "#14200c"
  };

  const inputStyle = {
    width: "100%",
    padding: "12px",
    marginTop: "8px",
    borderRadius: "8px",
    border: "1px solid rgba(255,255,255,0.18)",
    background: "#101b2b",
    color: "white",
    boxSizing: "border-box",
    font: "inherit"
  };

  const messageStyle = {
    padding: "13px",
    marginBottom: "10px",
    borderRadius: "10px",
    background: "rgba(255,255,255,0.05)",
    border: "1px solid rgba(255,255,255,0.07)"
  };

  // Restore login and connect to live match.
  useEffect(() => {
    let disposed = false;
    let socket;
    let reconnectTimer;
    let reconnectDelay = 2000;

    const savedToken = token();

    if (savedToken) {
      fetch(`${API}/api/auth/me`, {
        headers: { Authorization: `Bearer ${savedToken}` }
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("Session expired");
          return response.json();
        })
        .then((data) => {
          if (!disposed) setUser(data.user);
        })
        .catch(() => {
          localStorage.removeItem("krikbuzz_token");
        });
    }

    async function connect() {
      try {
        const response = await fetch(
          `${API}/api/matches/demo/balls?since=0`
        );

        if (!response.ok) {
          throw new Error("Could not load match data");
        }

        const data = await response.json();

        if (disposed) return;

        const initialBalls = data.balls || [];
        setBalls(initialBalls.slice(-60));

        lastSeq.current = initialBalls.reduce(
          (max, ball) => Math.max(max, Number(ball.seq)),
          0
        );

        setError("");
        openSocket();
      } catch {
        if (!disposed) {
          setError("Cannot connect to backend. Check that your API is running.");
          setConnection("Disconnected");
          reconnectTimer = setTimeout(connect, 3000);
        }
      }
    }

    function openSocket() {
      if (disposed) return;

      socket = new WebSocket(
        `wss://krikbuzz-live-2-hbk5.onrender.com/ws?matchId=demo&since=${lastSeq.current}`
      );

      socket.onopen = () => {
        if (disposed) return;
        setConnection("Connected");
        reconnectDelay = 2000;
      };

      socket.onmessage = (event) => {
        if (disposed) return;

        try {
          const message = JSON.parse(event.data);

          if (
            message.type === "ball" &&
            Number(message.seq) > lastSeq.current
          ) {
            lastSeq.current = Number(message.seq);
            setBalls((previous) => [...previous, message].slice(-60));
          }
        } catch {
          console.error("Invalid WebSocket message");
        }
      };

      socket.onerror = () => {
        if (!disposed) setConnection("Disconnected");
      };

      socket.onclose = () => {
        if (disposed) return;

        setConnection("Reconnecting");

        reconnectTimer = setTimeout(() => {
          openSocket();
        }, reconnectDelay);

        reconnectDelay = Math.min(reconnectDelay * 2, 15000);
      };
    }

    connect();

    return () => {
      disposed = true;
      clearTimeout(reconnectTimer);

      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, []);

  // Load leaderboard.
  useEffect(() => {
    if (activeTab !== "Leaderboard") return;

    let cancelled = false;

    async function loadLeaderboard() {
      setLeaderboardLoading(true);
      setLeaderboardError("");

      try {
        const response = await fetch(
          `${API}/api/matches/demo/leaderboard`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.detail || "Could not load leaderboard");
        }

        const rows = Array.isArray(data)
          ? data
          : data.leaderboard || data.entries || data.players || [];

        if (!cancelled) setLeaderboard(rows);
      } catch (err) {
        if (!cancelled) setLeaderboardError(err.message);
      } finally {
        if (!cancelled) setLeaderboardLoading(false);
      }
    }

    loadLeaderboard();

    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  // Load chat history when Fan Chat opens.
  useEffect(() => {
    if (activeTab !== "Fan Chat" || !user || !token()) return;

    let cancelled = false;

    async function loadChat() {
      setChatError("");

      try {
        const response = await fetch(
          `${API}/api/matches/demo/chat`,
          {
            headers: {
              Authorization: `Bearer ${token()}`
            }
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.detail || "Could not load chat");
        }

        if (!cancelled) {
          setChatMessages(data.messages || []);
        }
      } catch (err) {
        if (!cancelled) setChatError(err.message);
      }
    }

    loadChat();

    return () => {
      cancelled = true;
    };
  }, [activeTab, user]);

  const latestBall = balls[balls.length - 1];

  const runs = latestBall?.total_runs ?? 0;
  const wickets = latestBall?.total_wickets ?? 0;
  const legalBalls = latestBall?.legal_balls ?? 0;

  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

  const runRate = legalBalls
    ? (runs / (legalBalls / 6)).toFixed(2)
    : "0.00";

  const nextOver = latestBall
    ? Number(latestBall.over_number) + 1
    : 0;

  // Authentication.
  async function handleAuth(event) {
    event.preventDefault();
    setAuthMessage("");
    setAuthLoading(true);

    const endpoint = authMode === "signup" ? "signup" : "login";

    const payload = authMode === "signup"
      ? authForm
      : {
          email: authForm.email,
          password: authForm.password
        };

    try {
      const response = await fetch(`${API}/api/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Authentication failed");
      }

      localStorage.setItem("krikbuzz_token", data.access_token);

      setUser(data.user);
      setAuthMode(null);
      setAuthForm({ name: "", email: "", password: "" });
      setAuthMessage("");
      setChatMessages([]);
    } catch (err) {
      setAuthMessage(err.message || "Something went wrong");
    } finally {
      setAuthLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem("krikbuzz_token");
    setUser(null);
    setAuthMessage("");
    setPredictionMessage("");
    setChatMessages([]);
    setChatError("");
    setAiAnswer("");
  }

  // Submit prediction.
  async function submitPrediction(event) {
    event.preventDefault();
    setPredictionMessage("");

    if (!user || !token()) {
      setPredictionMessage("Please log in before submitting a prediction.");
      return;
    }

    if (!predictionBucket) {
      setPredictionMessage("Please select a runs prediction.");
      return;
    }

    setPredictionLoading(true);

    try {
      const response = await fetch(
        `${API}/api/matches/demo/predictions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token()}`
          },
          body: JSON.stringify({
            innings: 1,
            over: nextOver,
            bucket: predictionBucket
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Could not submit prediction."
        );
      }

      setPredictionMessage(
        data.message || `Prediction submitted for over ${nextOver + 1}!`
      );

      setPredictionBucket("");
    } catch (err) {
      setPredictionMessage(err.message);
    } finally {
      setPredictionLoading(false);
    }
  }

  // Refresh leaderboard.
  async function refreshLeaderboard() {
    setLeaderboardLoading(true);
    setLeaderboardError("");

    try {
      const response = await fetch(
        `${API}/api/matches/demo/leaderboard`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not load leaderboard");
      }

      const rows = Array.isArray(data)
        ? data
        : data.leaderboard || data.entries || data.players || [];

      setLeaderboard(rows);
    } catch (err) {
      setLeaderboardError(err.message);
    } finally {
      setLeaderboardLoading(false);
    }
  }

  // Send fan chat message.
  async function sendChat(event) {
    event.preventDefault();

    if (!user || !token()) {
      setChatError("Please log in to use Fan Chat.");
      return;
    }

    const message = chatText.trim();

    if (!message) {
      setChatError("Please enter a message.");
      return;
    }

    setChatLoading(true);
    setChatError("");

    try {
      const response = await fetch(
        `${API}/api/matches/demo/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token()}`
          },
          body: JSON.stringify({ text: message })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not send message");
      }

      if (data.chat) {
        setChatMessages((previous) => [
          ...previous,
          data.chat
        ].slice(-50));
      }

      setChatText("");
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatLoading(false);
    }
  }

  // Ask AI about the current match.
  async function askMatch(event) {
    event.preventDefault();

    if (!user || !token()) {
      setAiError("Please log in to ask questions.");
      return;
    }

    if (!question.trim()) {
      setAiError("Please enter a question.");
      return;
    }

    setAiLoading(true);
    setAiError("");
    setAiAnswer("");

    try {
      const response = await fetch(
        `${API}/api/matches/demo/ask`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token()}`
          },
          body: JSON.stringify({
            question: question.trim()
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "AI could not answer your question");
      }

      setAiAnswer(data.answer || "No answer received.");
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  const tabs = [
    { name: "Live", icon: Activity },
    { name: "Predictions", icon: Target },
    { name: "Leaderboard", icon: Trophy },
    { name: "Fan Chat", icon: MessageCircle },
    { name: "Ask AI", icon: Brain }
  ];

  return (
    <div className="app">
      <header className="navbar">
        <a className="brand" href="#">
          <span className="brand-icon">🏏</span>
          Krikbuzz<span>Live</span>
        </a>

        <div className="nav-right">
          <div className="live-indicator">
            <span className="live-dot" />
            LIVE MATCH CENTRE
          </div>

          {user ? (
            <div className="user-area">
              <span className="user-name">
                <User size={16} /> {user.name}
              </span>

              <button className="outline-btn" onClick={logout}>
                <LogOut size={15} /> Logout
              </button>
            </div>
          ) : (
            <div className="auth-buttons">
              <button
                className="outline-btn"
                onClick={() => {
                  setAuthMode("login");
                  setAuthMessage("");
                }}
              >
                <LogIn size={15} /> Login
              </button>

              <button
                className="primary-btn small-btn"
                onClick={() => {
                  setAuthMode("signup");
                  setAuthMessage("");
                }}
              >
                Sign Up
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <p className="eyebrow">YOUR ULTIMATE CRICKET EXPERIENCE</p>

          <h1>
            Every ball.<br />
            <span>Every moment.</span>
          </h1>

          <p className="hero-description">
            Experience cricket like never before.
          </p>
        </section>

        {error && (
          <div className="error-banner">
            {error}
            <button onClick={() => window.location.reload()}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        )}

        <section className="match-card">
          <div className="match-top">
            <div>
              <p className="eyebrow">DEMO MATCH</p>
              <p className="match-type">INTERNATIONAL CRICKET · DEMO</p>
            </div>

            <span className="live-badge">
              <span className="live-dot" /> LIVE
            </span>
          </div>

          <div className="teams">
            <div className="team">
              <span className="flag">🇮🇳</span>
              <h2>INDIA</h2>
              <p>Batting</p>
              <strong>{runs}/{wickets}</strong>
              <span className="overs">{overs} Overs</span>
            </div>

            <div className="versus">VS</div>

            <div className="team">
              <span className="flag">🇦🇺</span>
              <h2>AUSTRALIA</h2>
              <p>Bowling</p>
              <strong className="yet-to-bat">Yet to bat</strong>
              <span className="overs">Second innings</span>
            </div>
          </div>

          <div className="match-stats">
            <div>
              <span>Run Rate</span>
              <strong>{runRate}</strong>
            </div>
            <div>
              <span>Overs</span>
              <strong>{overs}</strong>
            </div>
            <div>
              <span>Deliveries</span>
              <strong>{legalBalls}</strong>
            </div>
          </div>
        </section>

        <nav className="tabs">
          {tabs.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className={activeTab === name ? "tab active" : "tab"}
              onClick={() => setActiveTab(name)}
            >
              <Icon size={17} />
              {name}
            </button>
          ))}
        </nav>

        {/* LIVE TAB */}
        {activeTab === "Live" && (
          <section className="content-grid">
            <div className="panel commentary-panel">
              <div className="panel-heading">
                <div>
                  <h2>Ball by Ball Commentary</h2>
                  <p>Follow every delivery in real time</p>
                </div>

                <span className="connection-status">
                  <span className="live-dot" />
                  {connection.toUpperCase()}
                </span>
              </div>

              <div className="commentary-list">
                {[...balls].reverse().map((ball) => (
                  <article className="ball-item" key={ball.seq}>
                    <span className="ball-over">
                      {ball.over_number}.{ball.ball_number}
                    </span>

                    <div className="ball-details">
                      <strong
                        className={
                          ball.wicket
                            ? "wicket-text"
                            : ball.runs === 4 || ball.runs === 6
                              ? "boundary-text"
                              : ""
                        }
                      >
                        {ball.wicket
                          ? "WICKET!"
                          : ball.runs === 4
                            ? "FOUR!"
                            : ball.runs === 6
                              ? "SIX!"
                              : `${ball.runs} RUN(S)`}
                      </strong>

                      <p>{ball.commentary}</p>

                      <small>
                        Score: {ball.total_runs}/{ball.total_wickets}
                      </small>
                    </div>
                  </article>
                ))}

                {balls.length === 0 && (
                  <div className="empty-state">
                    Waiting for the first delivery...
                  </div>
                )}
              </div>
            </div>

            <aside className="side-panels">
              <div className="panel side-panel">
                <div className="side-title">
                  <Trophy size={19} />
                  <h3>Top Fans</h3>
                </div>

                <p className="muted">
                  Open the Leaderboard tab to see fan rankings.
                </p>

                <button
                  className="primary-btn full-btn"
                  onClick={() => setActiveTab("Leaderboard")}
                >
                  View Leaderboard
                </button>
              </div>

              <div className="panel side-panel">
                <div className="side-title">
                  <Brain size={19} />
                  <h3>Ask the Match</h3>
                </div>

                <p className="muted">
                  Have a question about the match?
                </p>

                <button
                  className="primary-btn full-btn"
                  onClick={() => setActiveTab("Ask AI")}
                >
                  Ask AI
                </button>
              </div>
            </aside>
          </section>
        )}

        {/* PREDICTIONS TAB */}
        {activeTab === "Predictions" && (
          <section className="panel feature-panel">
            <Target size={35} />
            <h2>Match Predictions</h2>

            <p>
              Predict how many runs India will score in the upcoming over.
            </p>

            <div style={panelStyle}>
              <h3>Predict the next over</h3>

              <p className="muted">
                Innings 1 · Over {nextOver + 1}
              </p>

              {!user && (
                <p style={{ color: "#fbbf24" }}>
                  Please log in to submit your prediction.
                </p>
              )}

              <form onSubmit={submitPrediction}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
                    gap: "12px",
                    margin: "18px 0"
                  }}
                >
                  {["0-5", "6-10", "11+"].map((bucket) => (
                    <button
                      type="button"
                      key={bucket}
                      onClick={() => setPredictionBucket(bucket)}
                      style={{
                        padding: "16px 10px",
                        borderRadius: "9px",
                        cursor: "pointer",
                        fontWeight: "700",
                        color: "white",
                        border: predictionBucket === bucket
                          ? "2px solid #a3e635"
                          : "1px solid rgba(255,255,255,0.2)",
                        background: predictionBucket === bucket
                          ? "rgba(163,230,53,0.18)"
                          : "rgba(255,255,255,0.04)"
                      }}
                    >
                      {bucket} runs
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  className="primary-btn full-btn"
                  disabled={predictionLoading || !user}
                >
                  {predictionLoading ? "Submitting..." : "Submit Prediction"}
                </button>
              </form>

              {predictionMessage && (
                <p role="status" style={{ marginTop: "16px", color: "#a3e635" }}>
                  {predictionMessage}
                </p>
              )}
            </div>

            <p className="muted">
              Scoring: 10 points for an exact prediction, 3 points for an
              adjacent prediction.
            </p>
          </section>
        )}

        {/* LEADERBOARD TAB */}
        {activeTab === "Leaderboard" && (
          <section className="panel feature-panel">
            <Trophy size={35} />
            <h2>Top Fans Leaderboard</h2>
            <p>See how you rank against other cricket fans.</p>

            <div style={panelStyle}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  flexWrap: "wrap"
                }}
              >
                <h3>Player Rankings</h3>

                <button
                  style={actionButtonStyle}
                  onClick={refreshLeaderboard}
                  disabled={leaderboardLoading}
                >
                  <RefreshCw
                    size={14}
                    style={{ verticalAlign: "middle", marginRight: "6px" }}
                  />
                  Refresh
                </button>
              </div>

              {leaderboardLoading && <p>Loading leaderboard...</p>}

              {leaderboardError && (
                <p style={{ color: "#fbbf24" }}>{leaderboardError}</p>
              )}

              {!leaderboardLoading &&
                !leaderboardError &&
                leaderboard.length === 0 && (
                  <p className="muted">
                    No leaderboard entries yet. Submit a prediction to get started!
                  </p>
                )}

              {leaderboard.length > 0 && (
                <div style={{ overflowX: "auto", marginTop: "16px" }}>
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      textAlign: "left"
                    }}
                  >
                    <thead>
                      <tr>
                        {["Rank", "Player", "Points", "Predictions"].map((heading) => (
                          <th
                            key={heading}
                            style={{
                              padding: "12px",
                              borderBottom: "1px solid rgba(255,255,255,0.15)"
                            }}
                          >
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>

                    <tbody>
                      {[...leaderboard]
                        .sort((a, b) =>
                          Number(b.points ?? 0) - Number(a.points ?? 0)
                        )
                        .map((player, index) => (
                          <tr key={player.user_id ?? player.id ?? index}>
                            <td style={{ padding: "12px" }}>
                              {index + 1}
                            </td>

                            <td style={{ padding: "12px" }}>
                              {player.name ?? "Fan"}
                            </td>

                            <td style={{
                              padding: "12px",
                              color: "#a3e635",
                              fontWeight: "700"
                            }}>
                              {player.points ?? 0}
                            </td>

                            <td style={{ padding: "12px" }}>
                              {player.total_predictions ?? 0}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* FAN CHAT TAB */}
        {activeTab === "Fan Chat" && (
          <section className="panel feature-panel">
            <MessageCircle size={35} />

            <h2>Fan Chat</h2>
            <p>Discuss every boundary, wicket and match moment.</p>

            <div style={panelStyle}>
              <div className="side-title">
                <MessageCircle size={20} />
                <h3>Live Fan Discussion</h3>
              </div>

              {!user ? (
                <div style={{ marginTop: "20px" }}>
                  <p className="muted">
                    Login to send messages and join the cricket discussion.
                  </p>

                  <button
                    className="primary-btn"
                    onClick={() => {
                      setAuthMode("login");
                      setAuthMessage("");
                    }}
                  >
                    Login to Chat
                  </button>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      marginTop: "20px",
                      maxHeight: "400px",
                      overflowY: "auto",
                      padding: "8px"
                    }}
                  >
                    {chatMessages.length === 0 && (
                      <p className="muted">
                        No messages yet. Be the first to start the discussion!
                      </p>
                    )}

                    {chatMessages.map((message, index) => (
                      <div
                        key={message.id ?? index}
                        style={messageStyle}
                      >
                        <strong style={{ color: "#a3e635" }}>
                          {message.name || "Fan"}
                        </strong>

                        <p style={{
                          margin: "7px 0 0",
                          overflowWrap: "anywhere"
                        }}>
                          {message.text}
                        </p>

                        {message.created_at && (
                          <small className="muted">
                            {message.created_at}
                          </small>
                        )}
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={sendChat}
                    style={{ marginTop: "18px" }}
                  >
                    <label htmlFor="chat-message">
                      Your message
                    </label>

                    <textarea
                      id="chat-message"
                      value={chatText}
                      onChange={(event) => setChatText(event.target.value)}
                      placeholder="Share your thoughts about the match..."
                      maxLength={500}
                      rows={3}
                      style={{
                        ...inputStyle,
                        resize: "vertical"
                      }}
                    />

                    <div style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      flexWrap: "wrap",
                      marginTop: "10px"
                    }}>
                      <small className="muted">
                        Maximum 500 characters · 5 messages per 10 seconds
                      </small>

                      <button
                        type="submit"
                        className="primary-btn"
                        disabled={chatLoading || !chatText.trim()}
                      >
                        <Send size={15} />
                        {chatLoading ? "Sending..." : "Send Message"}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {chatError && (
                <p role="alert" style={{
                  color: "#fbbf24",
                  marginTop: "15px"
                }}>
                  {chatError}
                </p>
              )}

              <p className="muted" style={{ marginTop: "15px" }}>
                Messages are checked by AI moderation before being published.
              </p>
            </div>
          </section>
        )}

        {/* ASK AI TAB */}
        {activeTab === "Ask AI" && (
          <section className="panel feature-panel">
            <Brain size={35} />

            <h2>Ask the Match</h2>

            <p>
              Ask questions about the live match and get AI-powered answers.
            </p>

            <div style={panelStyle}>
              <div className="side-title">
                <Brain size={20} />
                <h3>Krikbuzz AI Assistant</h3>
              </div>

              {!user ? (
                <div style={{ marginTop: "20px" }}>
                  <p className="muted">
                    Login to ask the AI assistant about the current match.
                  </p>

                  <button
                    className="primary-btn"
                    onClick={() => {
                      setAuthMode("login");
                      setAuthMessage("");
                    }}
                  >
                    Login to Ask AI
                  </button>
                </div>
              ) : (
                <>
                  <form onSubmit={askMatch} style={{ marginTop: "20px" }}>
                    <label htmlFor="match-question">
                      Your question
                    </label>

                    <textarea
                      id="match-question"
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      placeholder="Example: What is India's current score?"
                      rows={3}
                      maxLength={500}
                      style={{
                        ...inputStyle,
                        resize: "vertical"
                      }}
                    />

                    <button
                      type="submit"
                      className="primary-btn full-btn"
                      style={{ marginTop: "15px" }}
                      disabled={aiLoading || !question.trim()}
                    >
                      <Brain size={16} />
                      {aiLoading ? "AI is thinking..." : "Ask Question"}
                    </button>
                  </form>

                  {aiError && (
                    <p role="alert" style={{
                      color: "#fbbf24",
                      marginTop: "15px"
                    }}>
                      {aiError}
                    </p>
                  )}

                  {aiAnswer && (
                    <div style={{
                      ...messageStyle,
                      marginTop: "20px",
                      border: "1px solid rgba(163,230,53,0.35)"
                    }}>
                      <div className="side-title">
                        <Brain size={18} />
                        <strong>Krikbuzz AI Answer</strong>
                      </div>

                      <p style={{
                        marginTop: "12px",
                        lineHeight: "1.7",
                        whiteSpace: "pre-wrap"
                      }}>
                        {aiAnswer}
                      </p>
                    </div>
                  )}
                </>
              )}

              <p className="muted" style={{ marginTop: "18px" }}>
                AI answers are based on the available live match information.
              </p>
            </div>
          </section>
        )}
      </main>

      <footer>
        <p>© 2026 Krikbuzz Live · Built for cricket fans ❤️</p>
      </footer>

      {/* LOGIN / SIGNUP MODAL */}
      {authMode && (
        <div
          className="modal-backdrop"
          onClick={() => setAuthMode(null)}
        >
          <div
            className="auth-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="close-modal"
              onClick={() => setAuthMode(null)}
            >
              ×
            </button>

            <div className="modal-icon">🏏</div>

            <h2>
              {authMode === "signup"
                ? "Create your account"
                : "Welcome back"}
            </h2>

            <p className="muted">
              {authMode === "signup"
                ? "Join the Krikbuzz cricket community."
                : "Login to your Krikbuzz account."}
            </p>

            <form onSubmit={handleAuth}>
              {authMode === "signup" && (
                <label>
                  Full name

                  <input
                    type="text"
                    placeholder="Enter your name"
                    value={authForm.name}
                    onChange={(event) =>
                      setAuthForm({
                        ...authForm,
                        name: event.target.value
                      })
                    }
                    required
                    maxLength={100}
                  />
                </label>
              )}

              <label>
                Email address

                <input
                  type="email"
                  placeholder="Enter your email"
                  value={authForm.email}
                  onChange={(event) =>
                    setAuthForm({
                      ...authForm,
                      email: event.target.value
                    })
                  }
                  required
                />
              </label>

              <label>
                Password

                <input
                  type="password"
                  placeholder="At least 8 characters"
                  value={authForm.password}
                  onChange={(event) =>
                    setAuthForm({
                      ...authForm,
                      password: event.target.value
                    })
                  }
                  minLength={8}
                  required
                />
              </label>

              {authMessage && (
                <p className="auth-error">{authMessage}</p>
              )}

              <button
                type="submit"
                className="primary-btn full-btn"
                disabled={authLoading}
              >
                {authLoading
                  ? "Please wait..."
                  : authMode === "signup"
                    ? "Create Account"
                    : "Login"}
              </button>
            </form>

            <p className="switch-auth">
              {authMode === "signup"
                ? "Already have an account?"
                : "Don't have an account?"}

              <button
                onClick={() => {
                  setAuthMode(
                    authMode === "signup" ? "login" : "signup"
                  );
                  setAuthMessage("");
                }}
              >
                {authMode === "signup" ? " Login" : " Sign up"}
              </button>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
