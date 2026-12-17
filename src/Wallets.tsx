import { useState } from "react";
import { type Entry, type Wallet, money, moneyNumber, today } from "./shared";
import {
  Form,
  Amount,
  cents,
  type FinanceProps,
  useWrite,
} from "./FinanceForm";
import { transferPairs, linkPair, unlink, cimbRates } from "./finance";
const kinds = ["Savings", "Current", "Credit card", "E-wallet", "Cash"];
function native(e: Entry) {
  return e.sgd ? "SGD " + moneyNumber.format(e.sgd / 100) : money(e.cents);
}
function descriptor(e: Entry) {
  return e.date + " · " + e.account + " · " + e.merchant + " · " + native(e);
}
export function Wallets({
  state,
  save,
  view,
}: FinanceProps & { view: (name: string) => void }) {
  const [editing, edit] = useState<Wallet>();
  const accounts = state.accounts || [];
  const names = [
    ...new Set([
      ...accounts.map((a) => a.name),
      ...state.entries.map((e) => e.account),
    ]),
  ];
  return (
    <div className="finance">
      <div className="fin-line">
        <p>Use the same account label when importing each statement.</p>
        <button
          className="button button-outline"
          onClick={() => edit({ name: "", kind: "Savings", currency: "MYR" })}
        >
          + Account
        </button>
      </div>
      <div className="fin-grid">
        {names.map((name) => {
          const rows = state.entries
            .filter((e) => e.account === name)
            .sort((a, b) => b.date.localeCompare(a.date));
          const wallet = accounts.find((a) => a.name === name) || {
            name,
            kind: rows.some((e) => e.source === "Credit card")
              ? "Credit card"
              : /tng|touch/i.test(name)
                ? "E-wallet"
                : "Savings",
            currency: rows.some((e) => e.sgd) ? "SGD" : "MYR",
          };
          const card = wallet.kind === "Credit card";
          const shown = (n: number) =>
            wallet.currency + " " + moneyNumber.format(n / 100);
          const nativeRows = rows.filter(
            (e) => !!e.sgd === (wallet.currency === "SGD"),
          );
          const movement = nativeRows.reduce(
            (n, e) =>
              n +
              (e.type === "transfer"
                ? e.direction === "income"
                  ? 1
                  : e.direction === "expense"
                    ? -1
                    : 0
                : e.type === "income"
                  ? 1
                  : -1) *
                (e.sgd || e.cents),
            0,
          );
          const complete =
            nativeRows.length === rows.length &&
            !rows.some((e) => e.type === "transfer" && !e.direction);
          const computed =
            wallet.opening != null && complete
              ? wallet.opening + (card ? -1 : 1) * movement
              : undefined;
          const balance = wallet.closing ?? computed;
          const recent = rows.find((e) => !e.manual);
          const last = state.history.find(
            (h) => h.importId && rows.some((e) => e.importId === h.importId),
          );
          return (
            <article key={name} className="panel fin-card wallet-card">
              <div className="fin-line">
                <span className="fin-tag">
                  {wallet.currency} · {wallet.kind}
                </span>
                <button
                  className="button button-text"
                  onClick={() => edit(wallet)}
                >
                  Edit
                </button>
              </div>
              <h2>{name}</h2>
              <small>
                {balance != null
                  ? (wallet.closing != null ? "Reported" : "Estimated") +
                    (card ? " outstanding" : " balance")
                  : "Recorded cash flow · MYR"}
              </small>
              <strong className="fin-big">
                {balance != null
                  ? shown(balance)
                  : money(
                      rows.reduce(
                        (n, e) =>
                          n +
                          (e.type === "transfer"
                            ? 0
                            : e.type === "income"
                              ? e.cents
                              : -e.cents),
                        0,
                      ),
                    )}
              </strong>
              {wallet.opening != null && (
                <small>
                  Opening {shown(wallet.opening)}
                  {computed != null && wallet.closing != null
                    ? " · Difference " + shown(wallet.closing - computed)
                    : ""}
                </small>
              )}
              {!complete && (
                <small>
                  Mixed currencies or missing directions prevent balance
                  estimates.
                </small>
              )}
              {card && wallet.limit && balance != null ? (
                <>
                  <progress value={Math.max(0, balance)} max={wallet.limit} />
                  <small>
                    {Math.round((balance / wallet.limit) * 100)}% used of{" "}
                    {shown(wallet.limit)}
                  </small>
                </>
              ) : null}
              {card && wallet.due && <b>Payment due {wallet.due}</b>}
              <small>
                {last
                  ? "Last import " + last.date
                  : recent
                    ? "Latest entry " + recent.date
                    : "No imported entries"}
              </small>
              <button
                className="button button-outline"
                onClick={() => view(name)}
              >
                View transactions ({rows.length})
              </button>
            </article>
          );
        })}
      </div>
      <Reconciliation state={state} save={save} />
      {editing && (
        <WalletForm
          wallet={editing}
          state={state}
          save={save}
          close={() => edit(undefined)}
        />
      )}
    </div>
  );
}
function WalletForm({
  state,
  save,
  wallet,
  close,
}: FinanceProps & { wallet: Wallet; close: () => void }) {
  const [kind, setKind] = useState(wallet.kind);
  const accounts = state.accounts || [];
  const rest = accounts.filter((a) => a.name !== wallet.name);
  return (
    <Form
      title={wallet.name || "New account"}
      save={save}
      close={close}
      remove={
        accounts.includes(wallet)
          ? () => ({ ...state, accounts: rest })
          : undefined
      }
      submit={(f) => {
        const name = String(f.get("name")).trim();
        if (
          !name ||
          (!wallet.name &&
            [
              ...accounts.map((a) => a.name),
              ...state.entries.map((e) => e.account),
            ].some((a) => a.toLowerCase() === name.toLowerCase()))
        )
          throw Error("Use a unique account name.");
        return {
          ...state,
          accounts: [
            ...rest,
            {
              name,
              kind,
              currency: String(f.get("currency")),
              opening: cents(f, "opening"),
              closing: cents(f, "closing"),
              limit: cents(f, "limit"),
              due: String(f.get("due") || ""),
            },
          ],
        };
      }}
    >
      <label className="form-field">
        Account label
        <input
          name="name"
          className="field-input"
          required
          maxLength={50}
          readOnly={!!wallet.name}
          defaultValue={wallet.name}
        />
      </label>
      <div className="form-pair">
        <label className="form-field">
          Type
          <select
            className="select-field"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label className="form-field">
          Currency
          <select
            name="currency"
            className="select-field"
            defaultValue={wallet.currency}
          >
            <option>MYR</option>
            <option>SGD</option>
          </select>
        </label>
      </div>
      <p className="form-hint">
        Optional balances in account currency. Enter the opening before the
        first recorded transaction and closing after the latest. For cards enter
        debt as positive. Removing settings keeps imported rows.
      </p>
      <div className="form-pair">
        <Amount label="Opening" signed name="opening" value={wallet.opening} />
        <Amount label="Closing" signed name="closing" value={wallet.closing} />
      </div>
      {kind === "Credit card" && (
        <>
          <Amount label="Credit limit" name="limit" value={wallet.limit} />
          <label className="form-field">
            Due date
            <input
              className="field-input"
              type="date"
              name="due"
              defaultValue={wallet.due}
            />
          </label>
        </>
      )}
    </Form>
  );
}

function Reconciliation({ state, save }: FinanceProps) {
  const { write, busy, warning } = useWrite(save);
  const [out, setOut] = useState(""),
    [incoming, setIn] = useState("");
  const available = state.entries
    .filter((e) => !e.manual && !e.link)
    .sort((a, b) => b.date.localeCompare(a.date));
  const pairs = transferPairs(state.entries);
  const links = new Map<string, Entry[]>();
  for (const e of state.entries)
    if (e.link) links.set(e.link.id, [...(links.get(e.link.id) || []), e]);
  const feeRows = state.entries.filter(
    (e) =>
      e.type === "expense" &&
      /\b(remittance fee|transfer fee|fx fee|foreign exchange fee|overseas transfer charge)\b/i.test(
        e.merchant,
      ),
  );
  const rates: Record<string, number> = cimbRates(state.entries);
  const repriced = state.entries.filter(
    (e) => !e.link && e.sgd && e.rateSource === "ECB" && rates[e.date],
  );
  function link(a: Entry, b: Entry) {
    if (!a || !b || a.account === b.account || a.id === b.id) return;
    if (
      confirm(
        "Mark both as transfers? This removes both from income and expenses.\n" +
          descriptor(a) +
          "\n" +
          descriptor(b),
      )
    )
      void write(
        {
          ...state,
          entries: linkPair(state.entries, a.id, b.id, crypto.randomUUID()),
        },
        () => {
          setOut("");
          setIn("");
        },
      );
  }
  function quote(a: Entry, b: Entry) {
    if (!!a.sgd === !!b.sgd)
      return "Difference " + money(Math.abs(a.cents - b.cents));
    return (
      "Effective rate · SGD 1 = RM " +
      ((a.sgd ? b.cents : a.cents) / (a.sgd || b.sgd!)).toFixed(5)
    );
  }
  const a = available.find((e) => e.id === out),
    b = available.find((e) => e.id === incoming);
  return (
    <section className="panel fin-card">
      <h2>Transfer matching</h2>
      <p>
        Check both sides before linking your own accounts. Confirmed CIMB pairs
        supply effective rates on the SGD date. A difference can include fees or
        exchange spread.
      </p>
      {warning}
      {!!feeRows.length && (
        <details>
          <summary>
            Possible transfer fees ·{" "}
            {money(feeRows.reduce((sum, e) => sum + e.cents, 0))}
          </summary>
          <p>
            Explicit charges in imported expenses across all dates. Do not add
            them a second time.
          </p>
          {feeRows.map((e) => (
            <small key={e.id}>{descriptor(e)}</small>
          ))}
        </details>
      )}
      <details open={pairs.length > 0}>
        <summary>Possible matches ({pairs.length})</summary>
        {pairs.map(({ a, b }) => (
          <div className="fin-line" key={a.id + "-" + b.id}>
            <span>
              {descriptor(a)}
              <small>→ {descriptor(b)}</small>
              <small>{quote(a, b)}</small>
            </span>
            <button
              disabled={busy}
              className="button button-outline"
              onClick={() => link(a, b)}
            >
              Link
            </button>
          </div>
        ))}
      </details>
      <details>
        <summary>Match manually</summary>
        <div className="form-grid">
          {["Money out", "Money in"].map((label, i) => (
            <label className="form-field" key={label}>
              {label}
              <select
                className="select-field"
                value={i ? incoming : out}
                onChange={(e) => (i ? setIn : setOut)(e.target.value)}
              >
                <option value="">Choose transaction</option>
                {available
                  .filter(
                    (e) =>
                      e.type === "transfer" ||
                      (i ? e.type === "income" : e.type === "expense"),
                  )
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {descriptor(e)}
                    </option>
                  ))}
              </select>
            </label>
          ))}
          {a && b && a.account !== b.account && (
            <>
              <b>{quote(a, b)}</b>
              <button
                className="button button-primary"
                disabled={busy}
                onClick={() => link(a, b)}
              >
                Link pair
              </button>
            </>
          )}
        </div>
      </details>
      {!!links.size && (
        <details>
          <summary>Linked transfers ({links.size})</summary>
          {[...links].map(([id, [a, b]]) => (
            <div className="fin-line" key={id}>
              <span>
                {descriptor(a)}
                {b && (
                  <>
                    <small>→ {descriptor(b)}</small>
                    <small>{quote(a, b)}</small>
                  </>
                )}
              </span>
              <button
                disabled={busy}
                className="button button-outline"
                onClick={() =>
                  void write({
                    ...state,
                    entries: state.entries.map((e) =>
                      e.link?.id === id ? unlink(e) : e,
                    ),
                  })
                }
              >
                Unlink
              </button>
            </div>
          ))}
        </details>
      )}
      {!!repriced.length && (
        <button
          className="button button-outline"
          disabled={busy}
          onClick={() => {
            if (
              confirm(
                "Replace ECB rates on " +
                  repriced.length +
                  " same-day entries with confirmed CIMB rates? This recalculates saved MYR amounts. Unlinking later will not reverse these rates.",
              )
            )
              void write({
                ...state,
                entries: state.entries.map((e) =>
                  repriced.includes(e)
                    ? {
                        ...e,
                        rate: rates[e.date],
                        rateSource: "CIMB",
                        rateDate: e.date,
                        cents: Math.round(e.sgd! * rates[e.date]),
                      }
                    : e,
                ),
              });
          }}
        >
          Apply CIMB rates to {repriced.length} existing entries
        </button>
      )}
    </section>
  );
}
