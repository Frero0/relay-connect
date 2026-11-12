import { useState } from "react";
import { api } from "./api";
import type { Call } from "./types";
import { translate, date, type Lang } from "./i18n";
type Entry = Call & { callerName: string; calleeName: string };
export default function CallHistory({ lang }: { lang: Lang }) {
  const [items, setItems] = useState<Entry[]>([]),
    [error, setError] = useState(false);
  const t = translate(lang);
  return (
    <details
      className="call-history"
      onToggle={(e) => {
        if (e.currentTarget.open)
          void api<{ items: Entry[] }>("/calls")
            .then((r) => {
              setItems(r.items);
              setError(false);
            })
            .catch(() => setError(true));
      }}
    >
      <summary>{t("Call history")}</summary>
      {error ? (
        <p role="alert">{t("SERVER_ERROR")}</p>
      ) : !items.length ? (
        <p>{t("No results")}</p>
      ) : (
        <div className="call-history-list">
          {items.map((c) => (
            <article key={c.id}>
              <strong>
                {c.callerName} → {c.calleeName}
              </strong>
              <span>
                {t(c.mode === "audio" ? "Audio call" : "Video call")} ·{" "}
                {t(
                  c.outcome === "declined"
                    ? "Call declined"
                    : c.outcome === "unanswered"
                      ? "No answer"
                      : c.outcome === "cancelled"
                        ? "Call cancelled"
                        : c.outcome === "failed"
                          ? "Call failed"
                          : "Call ended",
                )}
              </span>
              <small>
                {t("Requested")}:{" "}
                {date(new Date(c.requested).toISOString(), lang, true)}{" "}
                {date(new Date(c.requested).toISOString(), lang)} ·{" "}
                {t("Accepted")}:{" "}
                {c.accepted
                  ? date(new Date(c.accepted).toISOString(), lang)
                  : "—"}{" "}
                · {t("Finished")}:{" "}
                {c.ended ? date(new Date(c.ended).toISOString(), lang) : "—"} ·{" "}
                {t("Duration")}:{" "}
                {c.connected && c.ended
                  ? Math.max(0, Math.floor((c.ended - c.connected) / 1000)) +
                    " s"
                  : "—"}
              </small>
            </article>
          ))}
        </div>
      )}
    </details>
  );
}
