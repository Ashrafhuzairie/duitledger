import { useState, useLayoutEffect, useEffect, useRef } from "react";
import { endSession } from "./utils/supabase";
import { Overview, Icon } from "./Overview";
import { Transactions } from "./Transactions";
import { mountImport } from "./importWizard";
import { mountInbox } from "./telegram";
import {
  type Statement,
  type LedgerData,
  type Save,
  pageDetails,
  thisMonth,
  months,
  formatDate,
  plural,
} from "./shared";

const colors = {
  citrus: "#f4f5ef",
  mint: "#eff2fc",
  plum: "#f9f0e9",
  blue: "#f4f7fd",
};
const key = "duitledger.theme.v1";
function readTheme() {
  try {
    const saved = localStorage.getItem(key);
    if (saved && Object.hasOwn(colors, saved))
      return saved as keyof typeof colors;
  } catch {}
  return "citrus";
}
function currentPage() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pageDetails, hash)
    ? (hash as keyof typeof pageDetails)
    : "overview";
}
type Props = { state: LedgerData; save: Save; email?: string };
export default function Dashboard({ state, save, email }: Props) {
  const [page, setPage] = useState(currentPage),
    [month, setMonth] = useState(thisMonth),
    [theme, setTheme] = useState(readTheme);
  const [files, setFiles] = useState<Statement[]>(),
    [message, toast] = useState("");
  const picker = useRef<HTMLDetailsElement>(null);
  const [title, description] = pageDetails[page];
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", colors[theme]);
  }, [theme]);
  useEffect(() => {
    const change = () => {
      if (location.hash !== "#main") {
        setPage(currentPage());
        window.scrollTo(0, 0);
      }
    };
    const outside = (e: MouseEvent) => {
      if (picker.current && !picker.current.contains(e.target as Node))
        picker.current.open = false;
    };
    const sync = () => setTheme(readTheme());
    window.addEventListener("hashchange", change);
    document.addEventListener("click", outside);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("hashchange", change);
      document.removeEventListener("click", outside);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    document.title = title + " · DuitLedger";
  }, [title]);
  useEffect(() => {
    const timer = setTimeout(() => toast(""), 3800);
    return () => clearTimeout(timer);
  }, [message]);
  const options = [
    ...new Set([thisMonth, ...state.entries.map((e) => e.date.slice(0, 7))]),
  ]
    .sort()
    .reverse();
  const open = () => setFiles([]);
  const monthly = page === "overview" || page === "transactions";
  return (
    <>
      {" "}
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="app-wash" aria-hidden="true"></div>
      <div className="layout">
        <aside className="sidebar">
          <a
            className="brand"
            href="#overview"
            aria-label="DuitLedger overview"
          >
            <span className="brand-mark" aria-hidden="true">
              <span></span>
              <span></span>
              <span></span>
            </span>
            <span>
              Duit<span className="brand-accent">Ledger</span>
            </span>
          </a>
          <nav className="nav" aria-label="Main navigation">
            <a
              href="#overview"
              data-page="overview"
              aria-current={page === "overview" ? "page" : undefined}
            >
              <i className="icon" aria-hidden="true">
                &#xe464;
              </i>
              <span>Overview</span>
            </a>
            <a
              href="#transactions"
              data-page="transactions"
              aria-current={page === "transactions" ? "page" : undefined}
            >
              <i className="icon" aria-hidden="true">
                &#xe2f2;
              </i>
              <span>Transactions</span>
            </a>
            <a
              href="#imports"
              data-page="imports"
              aria-current={page === "imports" ? "page" : undefined}
            >
              <i className="icon" aria-hidden="true">
                &#xe4c0;
              </i>
              <span>Imports</span>
            </a>
            <a
              href="#account"
              data-page="account"
              aria-current={page === "account" ? "page" : undefined}
            >
              <i className="icon" aria-hidden="true">
                &#xe308;
              </i>
              <span>Account</span>
            </a>
          </nav>
          <div className="sidebar-footer">
            <span className="privacy-icon">
              <i className="icon" aria-hidden="true">
                &#xe308;
              </i>
            </span>
            <div>
              <strong>Private ledger</strong>
              <span>Synced to your account</span>
            </div>
          </div>
        </aside>
        <main id="main" className="main">
          <div className="workspace">
            <header className="page-header">
              <div>
                <h1 id="page-title">{title}</h1>
                <p id="page-description">{description}</p>
              </div>
              <div className="header-actions">
                <div className="header-controls">
                  <label
                    id="month-control"
                    hidden={!monthly}
                    className="month-control"
                  >
                    <i className="icon" aria-hidden="true">
                      &#xe10a;
                    </i>
                    <select
                      id="month"
                      aria-label="Spending month"
                      value={month}
                      onChange={(e) => setMonth(e.target.value)}
                    >
                      {options.map((m) => (
                        <option key={m} value={m}>
                          {months(m)}
                        </option>
                      ))}
                    </select>
                    <i className="icon chevron" aria-hidden="true">
                      &#xe136;
                    </i>
                  </label>
                  <details
                    className="theme-picker"
                    id="theme-picker"
                    ref={picker}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.currentTarget.open = false;
                        e.currentTarget.querySelector("summary")?.focus();
                      }
                    }}
                  >
                    <summary className="button button-outline">
                      <span className="theme-swatches" aria-hidden="true">
                        <i></i>
                        <i></i>
                        <i></i>
                      </span>
                      Theme
                      <i className="icon theme-chevron" aria-hidden="true">
                        &#xe136;
                      </i>
                    </summary>
                    <fieldset className="theme-menu">
                      <legend className="visually-hidden">
                        Dashboard theme
                      </legend>
                      <label className="theme-option theme-option-citrus">
                        <input
                          type="radio"
                          name="ledger-theme"
                          id="theme-citrus"
                          value="citrus"
                          checked={theme === "citrus"}
                          onChange={() => {
                            setTheme("citrus");
                            try {
                              localStorage.setItem(key, "citrus");
                            } catch {}
                          }}
                        />
                        <span className="theme-swatches" aria-hidden="true">
                          <i></i>
                          <i></i>
                          <i></i>
                        </span>
                        <span>Teal &amp; Citrus</span>
                      </label>
                      <label className="theme-option theme-option-mint">
                        <input
                          type="radio"
                          name="ledger-theme"
                          id="theme-mint"
                          value="mint"
                          checked={theme === "mint"}
                          onChange={() => {
                            setTheme("mint");
                            try {
                              localStorage.setItem(key, "mint");
                            } catch {}
                          }}
                        />
                        <span className="theme-swatches" aria-hidden="true">
                          <i></i>
                          <i></i>
                          <i></i>
                        </span>
                        <span>Indigo &amp; Mint</span>
                      </label>
                      <label className="theme-option theme-option-plum">
                        <input
                          type="radio"
                          name="ledger-theme"
                          id="theme-plum"
                          value="plum"
                          checked={theme === "plum"}
                          onChange={() => {
                            setTheme("plum");
                            try {
                              localStorage.setItem(key, "plum");
                            } catch {}
                          }}
                        />
                        <span className="theme-swatches" aria-hidden="true">
                          <i></i>
                          <i></i>
                          <i></i>
                        </span>
                        <span>Plum &amp; Terracotta</span>
                      </label>
                      <label className="theme-option theme-option-blue">
                        <input
                          type="radio"
                          name="ledger-theme"
                          id="theme-blue"
                          value="blue"
                          checked={theme === "blue"}
                          onChange={() => {
                            setTheme("blue");
                            try {
                              localStorage.setItem(key, "blue");
                            } catch {}
                          }}
                        />
                        <span className="theme-swatches" aria-hidden="true">
                          <i></i>
                          <i></i>
                          <i></i>
                        </span>
                        <span>Blue &amp; White</span>
                      </label>
                    </fieldset>
                  </details>
                </div>
                <button
                  className="button button-primary import-primary"
                  type="button"
                  data-action="import"
                  hidden={page === "account"}
                  onClick={open}
                >
                  <i className="icon" aria-hidden="true">
                    &#xe4c0;
                  </i>
                  Import statements
                </button>
              </div>
            </header>

            <div id="page-content">
              {page === "overview" && (
                <Overview state={state} month={month} theme={theme} />
              )}
              {monthly && (
                <Transactions
                  key={page + month}
                  state={state}
                  save={save}
                  month={month}
                  full={page === "transactions"}
                  open={open}
                  toast={toast}
                />
              )}
              {page === "imports" && (
                <Imports state={state} review={setFiles} />
              )}
              {page === "account" && (
                <section className="panel account-panel">
                  <h2>Signed in</h2>
                  <p className="form-hint">{email}</p>
                  <p className="form-hint">
                    This tab signs out after 15 minutes of inactivity. Save your
                    imports before stepping away.
                  </p>
                  <button
                    className="button button-outline"
                    data-action="sign-out"
                    onClick={() => void endSession()}
                  >
                    Sign out
                  </button>
                </section>
              )}
            </div>
          </div>
        </main>
      </div>
      {files && (
        <ImportDialog
          files={files}
          state={state}
          save={save}
          close={() => setFiles(undefined)}
          complete={(m, msg) => {
            setMonth(m);
            location.hash = "overview";
            toast(msg);
          }}
        />
      )}
      <div id="toast" className="toast" role="status" aria-live="polite">
        {message}
      </div>
    </>
  );
}
function ImportDialog({
  files,
  state,
  save,
  close,
  complete,
}: Props & {
  files: Statement[];
  close: () => void;
  complete: (month: string, message: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Keep the statement review tied to the revision that was open at the start.
  useEffect(() => mountImport(ref.current!, state, save, complete, files), []);
  return (
    <dialog
      ref={ref}
      onClose={close}
      id="import-dialog"
      className="modal"
      aria-labelledby="import-title"
    >
      <div className="modal-heading">
        <span className="modal-symbol">
          <i className="icon" aria-hidden="true">
            &#xe4c0;
          </i>
        </span>
        <button
          className="icon-button modal-close"
          type="button"
          data-close="import-dialog"
          aria-label="Close import"
        >
          <i className="icon" aria-hidden="true">
            &#xe4f6;
          </i>
        </button>
        <h2 id="import-title">Import statements</h2>
        <p id="import-description">Add the statements you want to import.</p>
      </div>
      <div id="import-body" className="modal-body"></div>
      <div id="import-footer" className="modal-footer"></div>
    </dialog>
  );
}
function Imports({
  state,
  review,
}: {
  state: LedgerData;
  review: (files: Statement[]) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(
    () =>
      mountInbox(
        ref.current!,
        state.history.map((h) => h.telegramId).filter(Boolean),
        review,
      ),
    [state.history, review],
  );
  return (
    <>
      <section className="import-summary" aria-label="Statement imports">
        <article className="panel import-card">
          <span className="import-icon">
            <Icon name="bank" />
          </span>
          <h2>Month-end statements</h2>
          <p>
            Add bank, credit-card and Touch ’n Go files together. Review the
            categories and transfers before saving the batch.
          </p>
          <button className="button button-outline" onClick={() => review([])}>
            <Icon name="upload" />
            Import statements
          </button>
        </article>
        <article className="panel import-card">
          <span className="import-icon">
            <Icon name="file" />
          </span>
          <h2>Spendee and other exports</h2>
          <p>
            PDF statements with selectable text, CSV and Excel files are
            supported. In Spendee, use More, then Export to download a CSV.
          </p>
        </article>
      </section>
      <section
        ref={ref}
        id="telegram-inbox"
        className="panel telegram-inbox"
        aria-labelledby="telegram-inbox-title"
      />
      <section className="panel import-history">
        <div className="panel-heading">
          <div>
            <h2>Import history</h2>
          </div>
        </div>
        {state.history.length ? (
          <ul>
            {state.history.map((b, i) => (
              <li key={i} className="history-row">
                <div>
                  <span className="import-icon">
                    <Icon name="file" />
                  </span>
                  <div>
                    <strong>{b.name}</strong>
                    <small>
                      {b.source} · {formatDate(b.date)}
                    </small>
                  </div>
                </div>
                <span>{plural(b.count, "transaction")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p>Your completed imports will appear here.</p>
        )}
      </section>
    </>
  );
}
