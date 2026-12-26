import { useState, useContext } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { AuthContext } from "../context/session";
import { api } from "../api";
export default function LoginPage({ register = false, onSwitch }) {
  const { user, setUser } = useContext(AuthContext);
  const { state } = useLocation();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (user) return <Navigate replace to={state?.from || "/"} />;
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      setUser(
        (
          await api(
            register ? "/auth/register/" : "/auth/login/",
            Object.fromEntries(new FormData(e.target)),
          )
        ).user,
      );
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <form className="panel narrow stack" onSubmit={submit}>
      <b>ADMIT ONE ✳</b>
      <h1>{register ? "Sign up" : "Log in"}</h1>
      <label>
        Username
        <input name="username" required autoComplete="username" />
      </label>
      {register && (
        <label>
          Email
          <input name="email" type="email" required autoComplete="email" />
        </label>
      )}
      <label>
        Password
        <input
          type="password"
          name="password"
          required
          autoComplete={register ? "new-password" : "current-password"}
        />
      </label>
      {register && (
        <label>
          Confirm password
          <input
            type="password"
            name="password2"
            autoComplete="new-password"
            required
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>
        {register ? "Create account" : "Enter theatre"}
      </button>
      {onSwitch ? (
        <button type="button" className="alt" onClick={onSwitch}>
          {register ? "Already a member? Log in" : "Create an account"}
        </button>
      ) : (
        <Link state={state} to={register ? "/login" : "/register"}>
          {register ? "Already a member? Log in" : "Create an account"}
        </Link>
      )}
    </form>
  );
}
