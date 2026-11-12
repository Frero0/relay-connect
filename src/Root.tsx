import { useState, useEffect } from "react";
import App from "./App";
import { api, Failure } from "./api";
import type { User } from "./types";
import { preferences, write } from "./local";
import { translate, type Key } from "./i18n";
export default function Root() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [register, setRegister] = useState(false),
    [username, setUsername] = useState(""),
    [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState<Key | null>(null),
    [busy, setBusy] = useState(false),
    [lang, setLang] = useState(preferences().lang);
  const t = translate(lang);
  useEffect(() => {
    void api<User | null>("/auth/me")
      .then(setUser)
      .catch(() => {})
      .finally(() => setLoading(false));
    const expired = () => {
      setLang(preferences().lang);
      setUser(null);
    };
    window.addEventListener("session-expired", expired);
    return () => window.removeEventListener("session-expired", expired);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  if (loading) return <div className="auth-screen">{t("Syncing…")}</div>;
  if (user)
    return (
      <App
        key={user.id}
        user={user}
        onLogout={async () => {
          await api("/auth/logout", {});
          setLang(preferences().lang);
          setUser(null);
        }}
      />
    );
  return (
    <div className="auth-screen">
      <section className="auth-brand">
        <span className="eyebrow">RELAY CONNECT</span>
        <h1>{t("Your conversations. Closer.")}</h1>
        <p>
          {t(
            "Shared rooms, focused conversations and one-to-one calls. Hosted on your own computer.",
          )}
        </p>
        <div className="auth-orbit">
          <span>r.</span>
        </div>
        <small>
          {t(
            "All rooms are shared by authenticated users. No private rooms or external accounts.",
          )}
        </small>
      </section>
      <section className="auth-form">
        <button
          className="auth-language"
          onClick={() => {
            const next = lang === "en" ? "it" : "en";
            setLang(next);
            write("preferences", { ...preferences(), lang: next });
          }}
        >
          {lang === "en" ? "Italiano" : "English"}
        </button>
        <h2>{t(register ? "Create local account" : "Welcome back")}</h2>
        <p>{t("Connect with your workspace.")}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError(null);
            try {
              setUser(
                await api<User>(register ? "/auth/register" : "/auth/login", {
                  username,
                  name,
                  password,
                }),
              );
              setPassword("");
            } catch (e) {
              setError(e instanceof Failure ? e.code : "SERVER_ERROR");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {t("Username")}
            <input
              required
              autoComplete="username"
              minLength={3}
              maxLength={30}
              pattern="[A-Za-z0-9_]+"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          {register && (
            <label>
              {t("Display name")}
              <input
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <label>
            {t("Password")}
            <input
              required
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              minLength={12}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <small>
            {t("Use 12–128 characters. No email or password recovery service.")}
          </small>
          {error && (
            <p className="error" role="alert">
              {t(error)}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {t(
              busy ? "Syncing…" : register ? "Create local account" : "Sign in",
            )}
          </button>
        </form>
        <button
          onClick={() => {
            setRegister(!register);
            setError(null);
          }}
        >
          {t(
            register
              ? "Already have an account? Sign in"
              : "New here? Create an account",
          )}
        </button>
        <a href="https://github.com/Frero0">Federico Santorsola</a>
      </section>
    </div>
  );
}
