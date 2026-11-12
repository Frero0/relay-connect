import { Hash } from "lucide-react";
import type { Room, Message } from "./types";
import { translate, type Lang } from "./i18n";
export default function RoomDetails({
  room,
  messages,
  lang,
}: {
  room?: Room;
  messages: Message[];
  lang: Lang;
}) {
  const t = translate(lang);
  return (
    <div className="details-content">
      {" "}
      <span className="details-icon">
        <Hash size={30} />
      </span>
      <h2>{room?.name || "Relay"}</h2>
      <p>{room?.description}</p>
      <h3>{t("Authors in this history")}</h3>
      {[...new Set(messages.map((m) => m.author))].map((a) => (
        <div className="person" key={a}>
          <span className="avatar">{a[0]}</span>
          {a}
        </div>
      ))}
      <small>{t("These are historical authors, not a presence list.")}</small>
      <div className="local-note">
        <h3>{t("Local team chat")}</h3>
        <p>
          {t(
            "Names are labels, not authenticated accounts. All rooms are shared.",
          )}
        </p>
      </div>
    </div>
  );
}
