import Ledger from "./ledger";
export type Entry = {
  id: string;
  date: string;
  merchant: string;
  category: string;
  cents: number;
  account: string;
  type: "expense" | "income" | "transfer";
  originalType?: string;
  incomeSource?: string;
  manual?: boolean;
  categoryReviewed?: boolean;
  predictedCategory?: string;
  confidence?: string;
  importId?: string;
  source?: string;
  sgd?: number;
  rate?: number;
  rateDate?: string;
  rateSource?: string;
  direction?: string;
  link?: { id: string; type: Entry["type"]; category: string };
};
export type ChecklistItem = {
  account: string;
  label: string;
  enabled: boolean;
  closing?: number;
  start?: string;
  end?: string;
};
export type LedgerData = {
  checklist?: { items: ChecklistItem[]; removed: string[] };
  started: boolean;
  entries: Entry[];
  history: {
    name: string;
    source: string;
    date: string;
    count: number;
    telegramId?: string;
    statementMonth?: string;
    monthCleared?: boolean;
    partial?: boolean;
    batchId?: string;
    importId?: string;
    debits?: number;
    credits?: number;
    currencies?: string[];
    issues?: Record<string, number>;
    difference?: number | null;
    parsedCount?: number;
    expected?: {
      debits?: number;
      credits?: number;
      count?: number;
      opening?: number;
      closing?: number;
      currency?: string;
    };
  }[];
  rules: Record<string, string>;
  statementChecks?: Record<string, string>;
  accounts?: Wallet[];
  budgets?: Budget[];
  goals?: Goal[];
  recurring?: Record<string, string>;
};
export type Wallet = {
  name: string;
  kind: string;
  currency: string;
  opening?: number;
  closing?: number;
  limit?: number;
  due?: string;
};
export type Budget = {
  id: string;
  category: string;
  day: number;
  limit: number;
  rollover: boolean;
  since: string;
};
export type Goal = {
  id: string;
  name: string;
  target: number;
  saved: number;
  deadline: string;
  monthly: number;
};
export type Save = (data: LedgerData) => Promise<void>;
export type Statement = {
  name: string;
  size: number;
  telegramId?: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
};
export const icons = {
  overview: 0xe464,
  list: 0xe2f2,
  upload: 0xe4c0,
  bank: 0xe0b4,
  banknote: 0xe588,
  receipt: 0xe3ec,
  chart: 0xe150,
  file: 0xeb1c,
  search: 0xe30c,
  info: 0xe2ce,
  check: 0xe182,
};
// The category artwork is a four-column sprite ordered left to right.
export const categoryArtwork = [
  "lunch",
  "dinner",
  "snacks",
  "dining",
  "groceries",
  "transport",
  "shopping",
  "bills",
  "entertainment",
  "health",
  "other",
  "income",
  "transfers",
  "travel",
  "home",
  "gifts",
];
export const categoryAliases = new Map([
  ["breakfast", "lunch"],
  ["coffee", "snacks"],
  ["food and drinks", "dining"],
  ["food drinks", "dining"],
  ["restaurants", "dining"],
  ["supermarket", "groceries"],
  ["public transport", "transport"],
  ["utilities", "bills"],
  ["subscriptions", "bills"],
  ["healthcare", "health"],
  ["health care", "health"],
  ["salary", "income"],
  ["transfer", "transfers"],
  ["holidays", "travel"],
  ["vacation", "travel"],
  ["housing", "home"],
  ["rent", "home"],
  ["gifts and donations", "gifts"],
  ["gifts donations", "gifts"],
  ["donations", "gifts"],
]);

export function categoryKey(category: string) {
  const normalized = Ledger.normalize(category);
  const key = categoryAliases.get(normalized) || normalized;
  return categoryArtwork.includes(key) ? key : "other";
}

export const categoryTone = (category: string) =>
  "var(--tone-" + categoryKey(category) + ")";

export const moneyNumber = new Intl.NumberFormat("en-MY", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const money = (cents: number) => "RM " + moneyNumber.format(cents / 100);
export const niceDate = new Intl.DateTimeFormat("en-MY", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
export const longMonth = new Intl.DateTimeFormat("en-MY", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
export const shortMonth = new Intl.DateTimeFormat("en-MY", {
  month: "long",
  timeZone: "UTC",
});
export const months = (month: string, names = longMonth) =>
  names.format(new Date(month + "-01T00:00:00Z"));
export const formatDate = (date: string) =>
  niceDate.format(new Date(date + "T00:00:00Z"));
export const plural = (
  count: number,
  singular: string,
  other = singular + "s",
) => count + " " + (count === 1 ? singular : other);

export const today = Ledger.localToday();
export const thisMonth = today.slice(0, 7);
export const pageDetails = {
  overview: ["Overview", "Cash flow across your accounts"],
  transactions: ["Transactions", "Review income, expenses and transfers"],
  wallets: ["Accounts", "Balances, cards and transfers"],
  plan: ["Planning", "Budgets, recurring bills and savings goals"],
  imports: ["Imports", "Bring your statements into one ledger"],
  account: [
    "Security & Privacy",
    "Manage your sign-in and protect your ledger",
  ],
};
