import { useEffect, useRef, useState } from "react";
import Ledger from "./ledger";
import { Art } from "./Overview";
import {
  formatDate,
  money,
  plural,
  type Entry,
  type LedgerData,
  type Save,
} from "./shared";

type Suggestion = { entry: Entry; category: string; reason: string };
type Props = {
  entries: Entry[];
  state: LedgerData;
  save: Save;
  done: (message: string) => void;
};

export function CategoryReview({ entries, state, save, done }: Props) {
  const [review, setReview] = useState<Suggestion[]>();
  const suggestions = entries.flatMap((entry) => {
    const match = Ledger.reviewSuggestion(entry, state.rules);
    return match
      ? [{ entry, category: match.category, reason: match.reason }]
      : [];
  });
  if (!suggestions.length && !review) return null;
  return (
    <>
      <div className="review-prompt">
        <span>{plural(suggestions.length, "category suggestion")}</span>
        <button
          type="button"
          className="button button-outline"
          onClick={() => setReview(suggestions)}
        >
          Review categories
        </button>
      </div>
      {review && (
        <ReviewDialog
          items={review}
          close={() => setReview(undefined)}
          apply={async (choices) => {
            await save({
              ...state,
              entries: state.entries.map((entry) => {
                const category = choices.get(entry.id);
                return category && entry.type === "expense"
                  ? { ...entry, category, categoryReviewed: true }
                  : entry;
              }),
            });
            done(plural(choices.size, "purchase") + " updated.");
          }}
        />
      )}
    </>
  );
}

function ReviewDialog({
  items,
  close,
  apply,
}: {
  items: Suggestion[];
  close: () => void;
  apply: (choices: Map<string, string>) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [limit, setLimit] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState(new Map<string, string>());
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function submit() {
    if (!choices.size || busy) return;
    setBusy(true);
    try {
      await apply(choices);
      ref.current?.close();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update categories.",
      );
      setBusy(false);
    }
  }
  return (
    <dialog
      className="modal category-review"
      ref={ref}
      aria-labelledby="review-title"
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <div className="modal-heading">
        <h2 id="review-title">Review categories</h2>
        <p>
          Tick the changes you want to save. Amounts and transaction types stay
          the same.
        </p>
      </div>
      <div className="modal-body">
        {items.slice(0, limit).map(({ entry, category, reason }) => (
          <label key={entry.id} className="review-choice">
            <input
              type="checkbox"
              disabled={busy}
              checked={choices.has(entry.id)}
              onChange={(e) => {
                const updated = new Map(choices);
                if (e.target.checked) updated.set(entry.id, category);
                else updated.delete(entry.id);
                setChoices(updated);
              }}
            />
            <span>
              <strong>{entry.merchant}</strong>
              <small>
                {formatDate(entry.date)} {entry.date.slice(0, 4)} ·{" "}
                {entry.account} · {money(entry.cents)}
              </small>
              <span className="category-change">
                {entry.category} → <Art category={category} />
                <b>{category}</b>
              </span>
              <small>{reason}</small>
            </span>
          </label>
        ))}
        {items.length > limit && (
          <button
            className="button button-text"
            type="button"
            onClick={() => setLimit(limit + 30)}
          >
            Show more suggestions
          </button>
        )}
      </div>
      <div className="modal-footer">
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="button button-outline"
          disabled={busy}
          onClick={() => ref.current?.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={busy || !choices.size}
          onClick={submit}
        >
          {busy ? "Saving…" : "Apply selected (" + choices.size + ")"}
        </button>
      </div>
    </dialog>
  );
}
