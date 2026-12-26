import { Component, useContext, useState } from "react";
import { Link, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthContext } from "./context/session";
import { api } from "./api";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import RoomPage from "./pages/RoomPage";

class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main>
        Something went wrong. <a href="/">Back to lobby</a>
      </main>
    ) : (
      this.props.children
    );
  }
}
function Shell() {
  const { user, setUser, notify } = useContext(AuthContext);
  const loc = useLocation();
  const [dark, setDark] = useState(localStorage.theme === "dark"),
    [menu, setMenu] = useState(false);
  const guard = (page) =>
    user ? (
      page
    ) : (
      <Navigate replace to="/login" state={{ from: loc.pathname + loc.hash }} />
    );
  function theme() {
    localStorage.theme = dark ? "light" : "dark";
    setDark(!dark);
  }
  return (
    <div className={dark ? "app dark" : "app"}>
      <header>
        <Link className="brand" to="/">
          ◩ E-Theatre
        </Link>
        <button
          className="menu"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          Menu
        </button>
        <nav className={menu ? "open" : ""} onClick={() => setMenu(false)}>
          {user ? (
            <>
              <Link to="/">Theatres</Link>
              <Link to="/profile">Profile</Link>
              <Link to="/settings">Settings</Link>
              <button
                onClick={() =>
                  api("/auth/logout/", {})
                    .then(() => setUser(null))
                    .catch((e) => notify(e.message))
                }
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login">Log in</Link>
              <Link className="btn" to="/register">
                Sign up
              </Link>
            </>
          )}
          <button
            className="tip"
            data-tip="Toggle dark mode"
            aria-label="Toggle dark mode"
            onClick={theme}
          >
            {dark ? "☀" : "◐"}
          </button>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route
            path="/rooms/:id"
            element={guard(<RoomPage key={loc.pathname + loc.hash} />)}
          />
          <Route
            path="/profile"
            element={guard(
              <article className="panel narrow">
                <b>MEMBER PASS</b>
                <h1>{user?.username}</h1>
                <p>{user?.email}</p>
                <Link to="/settings">Settings →</Link>
              </article>,
            )}
          />
          <Route
            path="/settings"
            element={guard(
              <article className="panel narrow">
                <h1>Settings</h1>
                <button onClick={theme}>
                  Use {dark ? "light" : "dark"} mode
                </button>
                <p>Saved on this device.</p>
              </article>,
            )}
          />
          <Route
            path="*"
            element={
              <>
                <h1>404 · Lost reel</h1>
                <Link to="/">Back to lobby</Link>
              </>
            }
          />
        </Routes>
      </main>
    </div>
  );
}
export default function App() {
  return (
    <Boundary>
      <Shell />
    </Boundary>
  );
}
