import { useEffect, useState, useRef, useCallback } from "react";
import { AuthContext } from "./session";
import { api } from "../api";
export function AuthProvider({ children }) {
  const [user, setUser] = useState(),
    [toast, setToast] = useState(""),
    [failed, setFailed] = useState(false);
  const timer = useRef();
  const notify = useCallback((text) => {
    setToast(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 4500);
  }, []);
  useEffect(() => {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("refreshToken");
    api("/auth/me/")
      .then((r) => {
        if (r?.user === undefined) throw new Error("Invalid session response");
        setUser(r.user);
      })
      .catch(() => setFailed(true));
  }, []);
  if (failed)
    return (
      <main>
        Cannot reach E-Theatre.{" "}
        <button onClick={() => location.reload()}>Retry</button>
      </main>
    );
  if (user === undefined)
    return <main className="skeleton">Opening theatre…</main>;
  return (
    <AuthContext.Provider value={{ user, setUser, notify }}>
      {children}
      <div role="status">{toast && <aside>{toast}</aside>}</div>
    </AuthContext.Provider>
  );
}
