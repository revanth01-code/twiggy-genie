"use client";

import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ArrowLeft,
  Sparkles,
  Wallet,
  ShieldCheck,
  Salad,
  X,
} from "lucide-react";
import { Brand, Mark, Prompts, Preferences, preferences } from "./common";
import { auth, client, me, failure, type User } from "./api";
import Workspace from "./workspace";

function Landing({
  start,
  signed,
}: {
  start: (text?: string) => void;
  signed: boolean;
}) {
  const about = useRef<HTMLDialogElement>(null);
  return (
    <main className="landing">
      <header className="sitebar wrap">
        <Brand />
        <nav>
          <button className="about" onClick={() => about.current?.showModal()}>
            How it works
          </button>
          <a className="about" href="/integrations/">
            Integrations
          </a>
          {!signed && <a href="#login">Log in</a>}
          <button className="btn dark" onClick={() => start()}>
            {signed ? "Open Genie" : "Sign up"}
            <ArrowUpRight size={18} />
          </button>
        </nav>
      </header>
      <div className="wrap hero">
        <div className="intro">
          <div className="kicker">
            <Sparkles size={18} fill="currentColor" /> Your AI food assistant
          </div>
          <h1>
            You crave it.
            <br />
            <em>Genie finds it.</em>
          </h1>
          <p>
            Tell Genie what you’re in the mood for. Get food picks that fit your
            diet, allergies and budget, then order in the same chat.
          </p>
          <button className="btn primary big" onClick={() => start()}>
            Start ordering <ArrowRight size={22} />
          </button>
        </div>
        <div
          className="feast"
          role="img"
          aria-label="Illustration of paneer biryani, lime and cucumber raita"
        >
          <div className="food" />
          <span className="doodle">✦</span>
          <span className="doodle second">✦</span>
          <svg viewBox="0 0 88 66" aria-hidden="true">
            <path
              d="M4 8Q18 15 30 31M7 47L26 51M54 4L55 21"
              stroke="currentColor"
              strokeWidth="6"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
          <div className="bubble">
            <Mark size={35} />
            What’s cooking?
          </div>
        </div>
      </div>
      <section className="try wrap">
        <h2>
          Try asking Genie <Sparkles size={21} />
        </h2>
        <Prompts pick={start} />
      </section>
      <footer className="wrap">
        <span>Simulated food ordering · No payments or real deliveries</span>
        <a href="/integrations/">MCP integrations</a>
        <button onClick={() => about.current?.showModal()}>How it works</button>
      </footer>
      <dialog ref={about} aria-label="How it works">
        <button
          className="icon close"
          aria-label="Close"
          onClick={() => about.current?.close()}
        >
          <X />
        </button>
        <h2>How it works</h2>
        <p>
          <Salad /> Set your city, diet and allergens. Genie checks listed
          ingredients. Cross-contact is still possible.
        </p>
        <p>
          <Wallet /> Choose a budget, then describe what you’d like and how soon
          you need it.
        </p>
        <p>
          <ShieldCheck /> Review the exact cart and confirm before ordering.
          Orders over ₹2,000 need a second approval.
        </p>
        <button className="btn primary" onClick={() => start()}>
          Start ordering <ArrowRight />
        </button>
      </dialog>
    </main>
  );
}

function Access({
  signup,
  enter,
}: {
  signup: boolean;
  enter: (token: string, u: User) => void;
}) {
  const [setup, setSetup] = useState(false),
    [busy, setBusy] = useState(false),
    [err, error] = useState("");
  const credentials = useRef({ email: "", password: "" });
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    error("");
    if (!setup) {
      credentials.current = {
        email: String(data.get("email")).trim(),
        password: String(data.get("password")),
      };
      if (signup) {
        setSetup(true);
        return;
      }
    }
    setBusy(true);
    try {
      const response = await client().get(
        signup ? "auth/signup" : "auth/login",
        auth,
        "POST",
        { ...credentials.current, ...(setup ? preferences(data) : {}) },
      );
      enter(response.token, response.user);
    } catch (e) {
      error(failure(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="access">
      <header className="sitebar wrap">
        <Brand />
        <a href="#home">
          <ArrowLeft size={17} /> Home
        </a>
      </header>
      <div className="accessgrid wrap">
        <div>
          <h1>
            Good food,
            <br />
            <em>your way.</em>
          </h1>
          <div className="food" />
        </div>
        <form onSubmit={submit} className="panel form" key={String(setup)}>
          {setup && (
            <button
              className="back"
              type="button"
              onClick={() => {
                error("");
                setSetup(false);
              }}
            >
              <ArrowLeft size={16} /> Account details
            </button>
          )}
          <h2>
            {setup
              ? "Your preferences"
              : signup
                ? "Create an account"
                : "Welcome back"}
          </h2>
          {setup ? (
            <Preferences />
          ) : (
            <>
              <label>
                Email
                <input
                  autoComplete="email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  defaultValue={credentials.current.email}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  name="password"
                  required
                  minLength={signup ? 12 : 1}
                  maxLength={72}
                />
              </label>
              {signup && <small>Use 12–72 characters.</small>}
            </>
          )}
          {err && <p role="alert">{err}</p>}
          <button className="btn primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : setup
                ? "Create account"
                : signup
                  ? "Continue"
                  : "Log in"}{" "}
            <ArrowRight size={18} />
          </button>
          <p>
            {signup ? "Have an account?" : "New to Twiggy?"}{" "}
            <a href={signup ? "#login" : "#signup"}>
              {signup ? "Log in" : "Sign up"}
            </a>
          </p>
        </form>
      </div>
    </main>
  );
}

export default function Home() {
  const [route, navigate] = useState("home"),
    [session, login] = useState<{ token: string; user: User }>(),
    [pending, wait] = useState(false);
  const [notice, notify] = useState(""),
    [draft, prefill] = useState("");
  function logout(expired = false) {
    sessionStorage.removeItem("twiggy.session");
    login(undefined);
    prefill("");
    notify(expired ? "Session expired. Log in again." : "");
    navigate("login");
    location.hash = "login";
  }
  useEffect(() => {
    let disposed = false;
    const sync = () => navigate(location.hash.slice(1) || "home");
    sync();
    window.addEventListener("hashchange", sync);
    const token = sessionStorage.getItem("twiggy.session");
    if (token) {
      wait(true);
      client(token, () => {
        if (!disposed) logout(true);
      })
        .get("auth/me", me)
        .then(({ user }) => {
          if (!disposed) login({ token, user });
        })
        .catch((e) => {
          if (!disposed) notify(failure(e));
        })
        .finally(() => {
          if (!disposed) wait(false);
        });
    }
    return () => {
      disposed = true;
      window.removeEventListener("hashchange", sync);
    };
  }, []);
  function enter(token: string, user: User) {
    sessionStorage.setItem("twiggy.session", token);
    login({ token, user });
    notify("");
    navigate("chat");
    location.hash = "chat";
  }
  const start = (text = "") => {
    prefill(text);
    location.hash = session ? "chat" : "signup";
  };
  if (pending)
    return (
      <main className="loading">
        <Mark /> Checking your session…
      </main>
    );
  return (
    <>
      {notice && (
        <div role="alert" className="notice">
          {notice}
          <button onClick={() => location.reload()}>Retry</button>
          <button aria-label="Dismiss" onClick={() => notify("")}>
            <X />
          </button>
        </div>
      )}
      {route === "home" ? (
        <Landing start={start} signed={!!session} />
      ) : !session ? (
        <Access
          key={route === "signup" ? "signup" : "login"}
          signup={route === "signup"}
          enter={enter}
        />
      ) : (
        <Workspace
          key={session.user.id}
          route={route}
          token={session.token}
          user={session.user}
          logout={logout}
          draft={draft}
          clearDraft={() => prefill("")}
          save={(user) => login({ ...session, user })}
        />
      )}
    </>
  );
}
