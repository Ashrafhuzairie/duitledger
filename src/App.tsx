import { lazy, Suspense, useState, useEffect } from "react";
import type { Session } from "@supabase/supabase-js";
import { watchActivity } from "./utils/session";
import { supabase, endSession } from "./utils/supabase";
import Auth from "./Auth";
const Dashboard = lazy(() => import("./Dashboard"));
import type { LedgerData } from "./shared";

export default function App() {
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
    const confirming = location.pathname === "/auth/confirm";
    let pending = confirming;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_, current) => {
      if (!pending) setSession(current);
    });
    if (confirming) {
      history.replaceState(null, "", "/login");
      async function confirm() {
        try {
          if (
            !token_hash ||
            (fragment.get("type") ?? query.get("type")) !== "email"
          )
            throw new Error();
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash,
            type: "email",
          });
          if (error || !data.session) throw new Error();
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
    if (session === null && !["/login", "/signup"].includes(location.pathname))
      history.replaceState(null, "", "/login");
  }, [session]);
  if (session === undefined)
    return <main className="auth-shell">Opening DuitLedger…</main>;
  return session ? (
    <Suspense
      fallback={<main className="auth-shell">Loading your ledger…</main>}
    >
      <Account key={session.user.id} session={session} />
    </Suspense>
  ) : (
    <Auth notice={notice} />
  );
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
