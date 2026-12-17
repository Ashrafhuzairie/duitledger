import { Checklist } from "./Checklist";
import { History } from "./History";
import { Wallets } from "./Wallets";
import { Planning } from "./Planning";
import { Insights, type Drill } from "./Insights";
import "./finance.css";
import Ledger from "./ledger";
import { PeriodPicker } from "./PeriodPicker";
import { Guide } from "./Guide";
import { ThemePicker, useTheme } from "./Theme";
import { useState, useEffect, useRef } from "react";
import { Security } from "./Security";
import { Overview, Icon } from "./Overview";
import { Transactions, Edit } from "./Transactions";
import { mountImport } from "./importWizard";
import { mountInbox } from "./telegram";
import {
  type Statement,
  type LedgerData,
  type Save,
  pageDetails,
  thisMonth,
  today,
} from "./shared";

function currentPage() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pageDetails, hash)
    ? (hash as keyof typeof pageDetails)
    : "overview";
}
type Props = { state: LedgerData; save: Save; email?: string };
export default function Dashboard({ state, save, email }: Props) {
  const [page, setPage] = useState(currentPage),
    [period, setPeriod] = useState(() => Ledger.calendarPeriod(thisMonth)),
    { theme } = useTheme();
  const [hidden, hide] = useState(false);
  const [filters, setFilters] = useState<Drill>({});
  const drill = (d: Drill) => {
    setFilters(d);
    if (d.date) setPeriod({ mode: "Custom", start: d.date, end: d.date });
    location.hash = "transactions";
  };
  const [adding, setAdding] = useState(false);
  const [files, setFiles] = useState<Statement[]>(),
    [message, toast] = useState("");
  const [title, description] = pageDetails[page];
  useEffect(() => {
    const change = () => {
      if (location.hash !== "#main") {
        if (currentPage() !== "transactions") setFilters({});
        setPage(currentPage());
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = title + " · DuitLedger";
  }, [title]);
  useEffect(() => {
    const timer = setTimeout(() => toast(""), 3800);
    return () => clearTimeout(timer);
  }, [message]);

  const periodKey = period.mode + period.start + period.end;
  const setMonth = (m: string) => setPeriod(Ledger.calendarPeriod(m));
  const options = [
    ...new Set([thisMonth, ...state.entries.map((e) => e.date.slice(0, 7))]),
  ]
    .sort()
    .reverse();
  const open = () => setFiles([]);
  const welcome = page === "overview" && state.entries.length === 0;
  const monthly = page === "overview" || page === "transactions";
  return (
    <>
      {" "}
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="app-wash" aria-hidden="true"></div>
      <div className={"layout" + (hidden && monthly ? " mask-money" : "")}>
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
              href="#wallets"
              data-page="wallets"
              aria-current={page === "wallets" ? "page" : undefined}
            >
              <Icon name="bank" />
              <span>Accounts</span>
            </a>
            <a
              href="#plan"
              data-page="plan"
              aria-current={page === "plan" ? "page" : undefined}
            >
              <Icon name="banknote" />
              <span>Plan</span>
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
              <span>Security</span>
            </a>
          </nav>
          <Guide />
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
                {monthly && !welcome && (
                  <button
                    className="mask-toggle"
                    onClick={() => hide(!hidden)}
                    aria-pressed={hidden}
                  >
                    {hidden ? "Show amounts" : "Hide amounts"}
                  </button>
                )}
              </div>
              <div className="header-actions">
                <div className="header-controls">
                  {monthly && !welcome && (
                    <PeriodPicker
                      period={period}
                      options={options}
                      apply={(p) => {
                        setFilters({});
                        setPeriod(p);
                      }}
                      entries={state.entries}
                    />
                  )}
                  <ThemePicker />
                </div>
                <button
                  className="button button-primary import-primary"
                  type="button"
                  data-action="import"
                  hidden={page === "account" || welcome}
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
              {page === "overview" && !welcome && (
                <Overview
                  key={periodKey}
                  selectMonth={setMonth}
                  add={() => setAdding(true)}
                  state={state}
                  period={period}
                  drill={drill}
                  theme={theme}
                />
              )}
              {page === "overview" && !welcome && (
                <Insights state={state} period={period} drill={drill} />
              )}
              {monthly && (
                <Transactions
                  initial={page === "transactions" ? filters : {}}
                  key={page + periodKey + JSON.stringify(filters)}
                  state={state}
                  save={save}
                  period={period}
                  add={() => setAdding(true)}
                  selectMonth={setMonth}
                  full={page === "transactions"}
                  open={open}
                  toast={toast}
                />
              )}
              {page === "wallets" && (
                <Wallets
                  state={state}
                  save={save}
                  view={(account) => {
                    const dates = state.entries
                      .filter((e) => e.account === account)
                      .map((e) => e.date)
                      .sort();
                    if (dates.length)
                      setPeriod({
                        mode: "Custom",
                        start: dates[0],
                        end: dates.at(-1)!,
                      });
                    drill({ account });
                  }}
                />
              )}
              {page === "plan" && <Planning state={state} save={save} />}
              {page === "imports" && (
                <>
                  <Checklist
                    state={state}
                    save={save}
                    initial={
                      period.mode === "Month"
                        ? period.start.slice(0, 7)
                        : thisMonth
                    }
                    open={open}
                  />
                  <Imports state={state} review={setFiles} />
                  <History state={state} save={save} />
                </>
              )}
              {page === "account" && <Security email={email} />}
            </div>
          </div>
        </main>
      </div>
      {adding && (
        <Edit
          state={state}
          save={save}
          close={() => setAdding(false)}
          entry={{
            id: "",
            category: "Income",
            type: "income",
            manual: true,
            account: "",
            date: Ledger.inPeriod(today, period) ? today : period.start,
            merchant: "",
            cents: 0,
          }}
          done={(date) => {
            if (!Ledger.inPeriod(date, period)) setMonth(date.slice(0, 7));
            toast("Income added.");
          }}
        />
      )}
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
  const ref = useRef<HTMLDivElement>(null);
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
        id="telegram-inbox"
        className="panel telegram-inbox"
        aria-labelledby="telegram-inbox-title"
      >
        <div ref={ref} />
        <Guide initial="telegram" />
      </section>
    </>
  );
}
