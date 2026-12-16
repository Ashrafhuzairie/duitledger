import { useRef } from "react";
import { createPortal } from "react-dom";
import "./privacy.css";

export const noticeVersion = "1.0";
export type NoticeLanguage = "EN" | "BM";
const translations = {
  EN: {
    title: "Privacy Notice",
    read: "Read Privacy Notice",
    consent:
      "I have read and understood the Privacy Notice and consent to DuitLedger collecting, storing and processing my personal and financial data for the purposes described in the notice.",
    close: "Back to registration",
    sections: [
      [
        "What we collect",
        "We collect your email, sign-in and security information, and your consent record. You choose which statements and entries to provide. They may contain names, account labels, transaction references, amounts and dates. Only provide information you are entitled to share.",
      ],
      [
        "Why we use it",
        "We use this information to create and protect your account, categorise transactions, calculate income and expenses, and show financial reports. Registration requires an email address, password and consent. You can decline by leaving the form. Without these, we cannot create an account.",
      ],
      [
        "How statements are handled",
        "Your browser reads direct uploads and unlocks PDFs locally. We save transaction details, categories, rules and import history to your account when you confirm an import. PDF passwords stay in your browser.",
      ],
      [
        "Service providers",
        "Cloudflare hosts the site and runs anti-bot checks. Supabase handles authentication and database storage. These services may process information outside Malaysia.",
      ],
      [
        "Optional Telegram imports",
        "If you link a bot, Telegram receives the files you send it. DuitLedger stores an encrypted bot token, Telegram identifiers and file details, and retrieves PDFs for review. You can disconnect in Imports or use direct uploads instead.",
      ],
      [
        "Your choices and contact",
        "You may request access or corrections, ask how to limit processing, raise a complaint or withdraw consent in writing. Contact the DuitLedger administrator through the same private channel used to invite you. Withdrawal may prevent continued use of the ledger. Never send passwords, codes or statements with a request.",
      ],
    ],
  },
  BM: {
    title: "Notis Privasi",
    read: "Baca Notis Privasi",
    consent:
      "Saya telah membaca dan memahami Notis Privasi serta bersetuju dengan pengumpulan, penyimpanan dan pemprosesan data peribadi dan kewangan saya oleh DuitLedger bagi tujuan yang dinyatakan dalam notis tersebut.",
    close: "Kembali ke pendaftaran",
    sections: [
      [
        "Data yang kami kumpulkan",
        "Kami mengumpulkan alamat e-mel, maklumat log masuk dan keselamatan serta rekod persetujuan anda. Anda memilih penyata dan transaksi yang ingin diberikan. Maklumat ini mungkin merangkumi nama, label akaun, rujukan transaksi, amaun dan tarikh. Hanya berikan maklumat yang anda berhak kongsikan.",
      ],
      [
        "Tujuan penggunaan data",
        "Kami menggunakan maklumat ini untuk mewujudkan dan melindungi akaun anda, mengelaskan transaksi, mengira pendapatan dan perbelanjaan serta memaparkan laporan kewangan. Pendaftaran memerlukan alamat e-mel, kata laluan dan persetujuan. Anda boleh menolak dengan meninggalkan borang ini. Tanpa maklumat dan persetujuan tersebut, kami tidak dapat mewujudkan akaun.",
      ],
      [
        "Pengendalian penyata",
        "Pelayar anda membaca fail yang dimuat naik secara langsung dan membuka kunci PDF pada peranti anda. Kami menyimpan butiran transaksi, kategori, peraturan dan sejarah import dalam akaun anda apabila anda mengesahkan import. Kata laluan PDF kekal dalam pelayar anda.",
      ],
      [
        "Penyedia perkhidmatan",
        "Cloudflare mengehoskan laman web dan menjalankan semakan untuk menghalang bot. Supabase mengendalikan pengesahan identiti dan penyimpanan data. Penyedia ini mungkin memproses maklumat di luar Malaysia.",
      ],
      [
        "Import pilihan melalui Telegram",
        "Jika anda memautkan bot, Telegram menerima fail yang anda hantar kepadanya. DuitLedger menyimpan token bot yang disulitkan, pengecam Telegram dan butiran fail serta mendapatkan PDF untuk semakan. Anda boleh memutuskan sambungan di bahagian Imports atau memuat naik fail secara langsung.",
      ],
      [
        "Pilihan dan cara menghubungi kami",
        "Anda boleh meminta akses atau pembetulan, bertanya cara mengehadkan pemprosesan, membuat aduan atau menarik balik persetujuan secara bertulis. Hubungi pentadbir DuitLedger melalui saluran peribadi yang digunakan untuk menjemput anda. Penarikan balik persetujuan mungkin menyebabkan anda tidak dapat terus menggunakan lejar. Jangan sertakan kata laluan, kod atau penyata dalam permintaan anda.",
      ],
    ],
  },
} as const;

export function PrivacyConsent({
  language,
  accepted,
  busy,
  onLanguage,
  onAccept,
}: {
  language: NoticeLanguage;
  accepted: boolean;
  busy: boolean;
  onLanguage: (language: NoticeLanguage) => void;
  onAccept: (accepted: boolean) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const copy = translations[language];
  const lang = language === "BM" ? "ms-MY" : "en-MY";
  const languages = (
    <div
      className="notice-languages"
      role="group"
      aria-label="Language / Bahasa"
    >
      {(["EN", "BM"] as const).map((l) => (
        <button
          type="button"
          key={l}
          disabled={busy}
          lang={l === "EN" ? "en" : "ms"}
          aria-pressed={language === l}
          onClick={() => {
            if (l !== language) {
              onLanguage(l);
              onAccept(false);
              if (content.current) content.current.scrollTop = 0;
            }
          }}
        >
          {l === "EN" ? "English" : "Bahasa Malaysia"}
        </button>
      ))}
    </div>
  );
  return (
    <div className="consent-box" lang={lang}>
      {languages}
      <button
        className="notice-link"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          modal.current?.showModal();
          if (content.current) content.current.scrollTop = 0;
        }}
      >
        {copy.read} ↗
      </button>
      <label className="check-field">
        <input
          name="pdpa"
          type="checkbox"
          required
          disabled={busy}
          checked={accepted}
          onChange={(e) => onAccept(e.target.checked)}
        />
        <span>{copy.consent}</span>
      </label>
      {createPortal(
        <dialog
          ref={modal}
          lang={lang}
          aria-labelledby="notice-title"
          className="modal privacy-notice"
        >
          <div className="notice-heading">
            <div>
              <small>DuitLedger · v{noticeVersion}</small>
              <h2 id="notice-title">{copy.title}</h2>
            </div>
            <button
              className="icon-button"
              type="button"
              aria-label={copy.close}
              onClick={() => modal.current?.close()}
            >
              ×
            </button>
          </div>
          {languages}
          <div
            className="notice-content"
            ref={content}
            tabIndex={0}
            role="region"
            aria-label={copy.title}
          >
            {copy.sections.map(([heading, text]) => (
              <section key={heading}>
                <h3>{heading}</h3>
                <p>{text}</p>
              </section>
            ))}
          </div>
          <div className="modal-footer">
            <button
              className="button button-primary"
              type="button"
              onClick={() => modal.current?.close()}
            >
              {copy.close}
            </button>
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  );
}
