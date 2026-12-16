import { lazy, Suspense, useState, useEffect } from "react";
import type { Session } from "@supabase/supabase-js";
import { watchActivity } from "./utils/session";
import { supabase, endSession } from "./utils/supabase";
import Auth from "./Auth";
import { SecurityShell, Challenge } from "./Security";
import { PasswordForm } from "./Password";
import "./security.css";
const resetKey = "duitledger.reset";
const Dashboard = lazy(() => import("./Dashboard"));
import type { LedgerData } from "./shared";

export default function App() {
  const [reset, setReset] = useState(sessionStorage.getItem(resetKey) === "1");
  const [session, setSession] = useState<Session | null>();
  const [notice, setNotice] = useState(
    new URLSearchParams(location.search).has("timeout")
      ? "Signed out after 15 minutes of inactivity. Please sign in again."
      : "",
  );
  const userId = session?.user.id;
  useEffect(() => {
    if (userId) return watchActivity(() => void endSession(true));
  }, [userId]);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const fragment = new URLSearchParams(location.hash.slice(1));
    const token_hash = fragment.get("token_hash") ?? query.get("token_hash");
    const resetRoute = location.pathname === "/reset-password";
    const confirming =
      location.pathname === "/auth/confirm" || (resetRoute && !!token_hash);
    function recovering() {
      sessionStorage.setItem(resetKey, "1");
      setReset(true);
    }
    let pending = confirming;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, current) => {
      if (pending) return;
      if (event === "PASSWORD_RECOVERY") recovering();
      if (!current) {
        sessionStorage.removeItem(resetKey);
        setReset(false);
        if (resetRoute)
          setNotice("The reset link may have expired. Request another link.");
      }
      setSession(current);
    });
    if (confirming) {
      history.replaceState(null, "", "/login");
      async function confirm() {
        try {
          if (
            !token_hash ||
            (fragment.get("type") ?? query.get("type")) !==
              (resetRoute ? "recovery" : "email")
          )
            throw new Error();
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash,
            type: resetRoute ? "recovery" : "email",
          });
          if (error || !data.session) throw new Error();
          if (resetRoute) recovering();
          setSession(data.session);
        } catch {
          setNotice(
            "This confirmation link is invalid or expired. Please sign in or request a new link.",
          );
          setSession(null);
        } finally {
          pending = false;
        }
      }
      void confirm();
    }
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (session && location.pathname !== "/")
      history.replaceState(null, "", "/");
    if (
      session === null &&
      !["/login", "/signup", "/forgot-password"].includes(location.pathname)
    )
      history.replaceState(null, "", "/login");
  }, [session]);
  if (session === undefined)
    return <main className="auth-shell">Opening DuitLedger…</main>;
  return session ? (
    <Suspense
      fallback={<main className="auth-shell">Loading your ledger…</main>}
    >
      <Access key={session.user.id} session={session} reset={reset} />
    </Suspense>
  ) : (
    <Auth notice={notice} />
  );
}

function Access({ session, reset }: { session: Session; reset: boolean }) {
  const [state, setState] = useState("loading");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    let busy = false;
    const check = async () => {
      if (busy || !active) return;
      busy = true;
      try {
        const { data, error } = await supabase.rpc("duitledger_security_state");
        if (active) setState(error ? "error" : data);
      } catch {
        if (active) setState("error");
      } finally {
        busy = false;
      }
    };
    void check();
    const timer = setInterval(check, 60000);
    const resume = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [attempt]);
  function refresh() {
    setState("loading");
    retry((i) => i + 1);
  }
  if (state === "loading")
    return <main className="auth-shell">Checking your session…</main>;
  if (state === "challenge") return <Challenge complete={refresh} />;
  if (state === "expired")
    return (
      <SecurityShell title="Session ended">
        <p>Please sign out and log in again.</p>
      </SecurityShell>
    );
  if (!["password", "verified"].includes(state))
    return (
      <SecurityShell title="Couldn’t verify your session">
        <button className="button button-primary" onClick={refresh}>
          Try again
        </button>
      </SecurityShell>
    );
  if (reset)
    return (
      <SecurityShell title="Reset your password">
        <PasswordForm recovery />
      </SecurityShell>
    );
  return <Account key={session.user.id} session={session} />;
}

function Account({ session }: { session: Session }) {
  const id = session.user.id;
  const [record, setRecord] = useState<{
    data: LedgerData;
    revision: number;
  }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { data, error } = await supabase
        .from("ledgers")
        .select("data,revision")
        .eq("user_id", id)
        .abortSignal(controller.signal)
        .maybeSingle();
      if (controller.signal.aborted) return;
      if (error)
        setError(
          "Could not load your ledger. Check your connection and try again.",
        );
      else
        setRecord(
          data ?? {
            revision: 0,
            data: { started: false, entries: [], history: [], rules: {} },
          },
        );
    }
    void load();
    return () => controller.abort();
  }, [id]);
  async function save(next: LedgerData) {
    const {
      data: { session: current },
    } = await supabase.auth.getSession();
    if (!record || current?.user.id !== id)
      throw new Error("Your session changed. Reload DuitLedger.");
    const { data, error, status } = await supabase.rpc("save_own_ledger", {
      expected_revision: record.revision,
      next_data: next,
    });
    if (status === 409 || error?.code === "PT409")
      throw new Error(
        "Your ledger changed on another device or tab. Reload before saving.",
      );
    if (error || !Number.isInteger(data?.[0]?.revision))
      throw new Error("Could not save your ledger. Please try again.");
    setRecord({ data: next, revision: data[0].revision });
  }
  if (!record)
    return (
      <main className="auth-shell">
        <div className="panel empty">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button
                className="button button-primary"
                onClick={() => location.reload()}
              >
                Try again
              </button>
              <button
                className="button button-outline"
                onClick={() => void endSession()}
              >
                Sign out
              </button>
            </>
          ) : (
            "Loading your ledger…"
          )}
        </div>
      </main>
    );
  return (
    <Dashboard state={record.data} save={save} email={session.user.email} />
  );
}
