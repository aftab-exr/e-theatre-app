import { Component, useContext, useState } from "react";
import {
  Link,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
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
function RoomGate() {
  const { user } = useContext(AuthContext);
  const [register, toggle] = useState(false);
  // Keep an incoming fragment on its original URL until the join succeeds.
  if (!user)
    return (
      <LoginPage
        key={String(register)}
        register={register}
        onSwitch={() => toggle(!register)}
      />
    );
  return <RoomPage />;
}

function Shell() {
  const { user, setUser, notify } = useContext(AuthContext);
  const loc = useLocation();
  const navigate = useNavigate();
  const settings = loc.pathname === "/settings" && user;
  const valid = (path) =>
    typeof path === "string" &&
    /^\/(?:profile|rooms\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})?$/.test(
      path,
    );
  const previous = settings && valid(loc.state?.from) ? loc.state.from : null;
  const settingsLink = {
    to: "/settings",
    state: valid(loc.pathname) ? { from: loc.pathname } : null,
  };
  const [dark, setDark] = useState(localStorage.theme === "dark"),
    [menu, setMenu] = useState(false);
  const guard = (page) =>
    user ? (
      page
    ) : (
      <Navigate replace to="/login" state={{ from: loc.pathname }} />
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
              {!settings && <Link {...settingsLink}>Settings</Link>}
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
        <div hidden={!!settings}>
          <Routes location={previous || loc}>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route
              path="/rooms/:id"
              element={<RoomGate key={previous || loc.pathname} />}
            />
            <Route
              path="/profile"
              element={guard(
                <article className="panel narrow">
                  <b>MEMBER PASS</b>
                  <h1>{user?.username}</h1>
                  <p>{user?.email}</p>
                  <Link {...settingsLink}>Settings →</Link>
                </article>,
              )}
            />
            <Route path="/settings" element={guard(null)} />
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
        </div>
        {settings && (
          <article className="panel narrow">
            <button
              className="alt"
              onClick={() =>
                previous ? navigate(-1) : navigate("/", { replace: true })
              }
            >
              ← Back
            </button>
            <h1>Settings</h1>
            <button onClick={theme}>Use {dark ? "light" : "dark"} mode</button>
            <p>Saved on this device.</p>
          </article>
        )}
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
