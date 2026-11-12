import { Fragment, useEffect, useState } from "react";
import {
  Hash,
  Plus,
  Search,
  Send,
  Paperclip,
  Star,
  ChevronLeft,
  Info,
  ArrowDown,
  Reply,
  Link,
  MessageSquare,
  Settings,
  X,
} from "lucide-react";
import type { Room } from "./types";
import { api } from "./api";
import { date, dayKey, outcomeKey } from "./i18n";
import { unread } from "./local";
import Dialog from "./Dialog";
import CallWorkspace from "./CallWorkspace";
import { useCalls } from "./useCalls";
import RoomDetails from "./RoomDetails";
import { useRelay } from "./useRelay";
export default function App({
  user,
  onLogout,
}: {
  user: import("./types").User;
  onLogout: () => Promise<void>;
}) {
  const {
    bottom,
    searchGeneration,
    prefs,
    setPrefs,
    me,
    rooms,
    roomId,
    setRoomId,
    messages,
    cursor,
    contextMode,
    seen,
    image,
    setImage,
    reply,
    setReply,
    error,
    setError,
    connection,
    sending,
    roomSearch,
    setRoomSearch,
    modal,
    setModal,
    newName,
    setNewName,
    description,
    setDescription,
    details,
    setDetails,
    searchOpen,
    setSearchOpen,
    query,
    setQuery,
    global,
    setGlobal,
    results,
    setResults,
    highlight,
    newCount,
    setNewCount,
    storageWarning,
    zoom,
    setZoom,
    t,
    room,
    text,
    scroll,
    near,
    fail,
    refreshRooms,
    choose,
    draft,
    send,
    earlier,
    search,
  } = useRelay(user);
  const calls = useCalls(user, roomId);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width:800px)").matches,
  );
  useEffect(() => {
    const m = matchMedia("(max-width:800px)");
    const change = () => setCompact(m.matches);
    m.addEventListener("change", change);
    return () => m.removeEventListener("change", change);
  }, []);
  return (
    <div className={"app " + (roomId ? "has-room" : "")}>
      <aside className="sidebar">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setRoomId("");
            history.pushState(null, "", "/");
          }}
        >
          <span className="brand-icon">
            <MessageSquare size={22} />
          </span>
          relay<span className="dot">.</span>
          <small className="connect-mark">CONNECT</small>
        </a>
        <p className="eyebrow">{t("Team chat & calls")}</p>
        <div className="workspace-label">
          {t("Workspace")} <span>{t("Local")}</span>
        </div>
        <div className="sidebar-heading">
          <h2>{t("Rooms")}</h2>
          <button
            title={t("New room")}
            aria-label={t("New room")}
            onClick={() => setModal("room")}
          >
            <Plus size={18} />
          </button>
        </div>
        <label className="room-search">
          <Search size={16} />
          <input
            aria-label={t("Search rooms")}
            placeholder={t("Search rooms")}
            value={roomSearch}
            onChange={(e) => setRoomSearch(e.target.value)}
          />
        </label>
        <nav>
          {rooms
            .filter((r) =>
              r.name.toLowerCase().includes(roomSearch.toLowerCase()),
            )
            .sort(
              (a, b) =>
                Number(prefs.favorites.includes(b.id)) -
                Number(prefs.favorites.includes(a.id)),
            )
            .map((r) => (
              <button
                className={"room " + (r.id === roomId ? "selected" : "")}
                key={r.id}
                onClick={() => choose(r.id)}
              >
                <span className="hash">
                  <Hash size={20} />
                </span>
                <span className="room-copy">
                  <b>
                    {r.name}
                    {prefs.favorites.includes(r.id) && " ☆"}
                  </b>
                  <small>
                    {r.lastKind !== "call" && r.lastAuthor
                      ? r.lastAuthor + ": "
                      : ""}
                    {r.lastKind === "call"
                      ? t("Call event")
                      : r.lastText ||
                        t(r.count ? "Shared image" : "New conversation")}
                  </small>
                </span>
                {unread(r.lastSeq, seen[r.id]) && (
                  <i className="unread" aria-label={t("New messages")} />
                )}
              </button>
            ))}
          {!rooms.filter((r) =>
            r.name.toLowerCase().includes(roomSearch.toLowerCase()),
          ).length && <p className="muted">{t("No rooms found")}</p>}
        </nav>
        <div className="sidebar-bottom">
          <div className="identity">
            <span className="avatar">{me.name.slice(0, 1) || "?"}</span>
            <div>
              <b>{me.name || user.username}</b>
              <small>{user.username}</small>
            </div>
            <button
              aria-label={t("Theme")}
              onClick={() => setModal("settings")}
            >
              <Settings size={18} />
            </button>
          </div>
          <a href="https://github.com/Frero0">Federico Santorsola</a>
        </div>
      </aside>
      <main className="main">
        <CallWorkspace
          calls={calls}
          user={user}
          roomId={roomId}
          lang={prefs.lang}
        />
        <header>
          <button
            className="mobile-back"
            aria-label={t("Back to rooms")}
            onClick={() => {
              setRoomId("");
              history.pushState(null, "", "/");
            }}
          >
            <ChevronLeft />
          </button>
          <div className="room-title">
            <span className="hash">
              <Hash />
            </span>
            <div>
              <h1>{room?.name || t("Select a room")}</h1>
              <small>{room?.description || t("Team chat & calls")}</small>
            </div>
          </div>
          <div className="header-actions">
            <span
              className={
                "connection " + (connection === "Connected" ? "live" : "")
              }
            >
              <i />
              {t(connection)}
            </span>
            <button
              aria-label={t("Search history")}
              onClick={() => setSearchOpen((x) => !x)}
            >
              <Search size={18} />
            </button>
            <button
              aria-label={t("Details")}
              aria-pressed={details}
              onClick={() => setDetails((x) => !x)}
            >
              <Info size={18} />
            </button>
            {room && (
              <button
                aria-label={t("Favorite room")}
                aria-pressed={prefs.favorites.includes(room.id)}
                onClick={() =>
                  setPrefs({
                    ...prefs,
                    favorites: prefs.favorites.includes(room.id)
                      ? prefs.favorites.filter((x) => x !== room.id)
                      : [...prefs.favorites, room.id],
                  })
                }
              >
                <Star
                  size={18}
                  fill={
                    prefs.favorites.includes(room.id) ? "currentColor" : "none"
                  }
                />
              </button>
            )}
            <button
              aria-label={t("Language")}
              onClick={() =>
                setPrefs({ ...prefs, lang: prefs.lang === "en" ? "it" : "en" })
              }
            >
              {prefs.lang.toUpperCase()}
            </button>
          </div>
        </header>
        {storageWarning && (
          <p className="error" role="alert">
            {t(
              "Local storage unavailable. Preferences and drafts may be lost.",
            )}
          </p>
        )}
        {error && (
          <div className="error" role="alert">
            {t(error)}{" "}
            <button aria-label={t("Close")} onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        {searchOpen && (
          <section className="search-panel">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <input
                autoFocus
                aria-label={t("Search history")}
                placeholder={t("Search history")}
                minLength={2}
                maxLength={100}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  searchGeneration.current++;
                  setResults(null);
                }}
              />
              <select
                aria-label={t("Search")}
                value={global ? "all" : "room"}
                onChange={(e) => {
                  setGlobal(e.target.value === "all");
                  setResults(null);
                  searchGeneration.current++;
                }}
              >
                <option value="room">{t("This room")}</option>
                <option value="all">{t("All rooms")}</option>
              </select>
              <button className="primary">{t("Search")}</button>
            </form>
            {results && (
              <div className="results">
                <h2>{t("Search results")}</h2>
                {!results.items.length && <p>{t("No results")}</p>}
                {results.items.map((m) => (
                  <button key={m.id} onClick={() => choose(m.roomId, m.id)}>
                    <small>
                      {rooms.find((r) => r.id === m.roomId)?.name} · {m.author}{" "}
                      · {date(m.date, prefs.lang, true)}
                    </small>
                    <p>{m.text}</p>
                  </button>
                ))}
                {results.cursor && (
                  <button onClick={() => void search(results.cursor!)}>
                    {t("Load more")}
                  </button>
                )}
              </div>
            )}
          </section>
        )}
        <div className="conversation-body">
          <section className="conversation">
            <div
              className="messages"
              ref={scroll}
              aria-label={t("Rooms")}
              onScroll={() => {
                const s = scroll.current!;
                near.current =
                  s.scrollHeight - s.scrollTop - s.clientHeight < 80;
                if (near.current) setNewCount(0);
              }}
            >
              {cursor && (
                <button className="load-earlier" onClick={() => void earlier()}>
                  {t("Earlier messages")}
                </button>
              )}
              {!messages.length && (
                <div className="empty">
                  <span className="empty-icon">
                    <MessageSquare size={32} />
                  </span>
                  <h2>{t(room ? "No messages yet" : "Select a room")}</h2>
                  <p>{t("Start a conversation or create a room.")}</p>
                </div>
              )}
              {messages.map((m, i) => (
                <Fragment key={m.id}>
                  {dayKey(m.date) !==
                    dayKey(messages[i - 1]?.date || "1970-01-01") && (
                    <div className="day">
                      <span>{date(m.date, prefs.lang, true)}</span>
                    </div>
                  )}
                  <article
                    id={"m-" + m.id}
                    className={
                      (m.kind === "call" ? "system-call " : "") +
                      "message " +
                      (m.participantId === me.id ? "mine " : "") +
                      (highlight === m.id ? "highlight" : "")
                    }
                  >
                    <span className="avatar">{m.author.slice(0, 1)}</span>
                    <div className="message-content">
                      <div className="message-meta">
                        <strong>
                          {m.kind === "call" ? t("Call event") : m.author}
                        </strong>
                        {m.participantId === me.id && <span>{t("You")}</span>}
                        <time dateTime={m.date}>
                          {date(m.date, prefs.lang)}
                        </time>
                      </div>
                      {m.replyId && (
                        <button
                          className="quoted"
                          onClick={() => choose(m.roomId, m.replyId!)}
                        >
                          <Reply size={14} />
                          <span>
                            <b>{m.replyAuthor}</b>
                            <small>{m.replyText || t("Shared image")}</small>
                          </span>
                        </button>
                      )}
                      <div className="bubble">
                        {m.kind === "call" ? (
                          <p>
                            {m.callCallerName} → {m.callCalleeName}:{" "}
                            {t(
                              m.callMode === "audio"
                                ? "Audio call"
                                : "Video call",
                            )}{" "}
                            · {t(outcomeKey(m.callOutcome))}
                          </p>
                        ) : (
                          m.text && <p>{m.text}</p>
                        )}
                        {m.attachment && (
                          <button
                            className="image-button"
                            onClick={() => {
                              setZoom("/uploads/" + m.attachment);
                              setModal("image");
                            }}
                          >
                            <img
                              src={"/uploads/" + m.attachment}
                              alt={t("Shared image")}
                              onError={(e) => {
                                e.currentTarget.alt = t("Image unavailable");
                                e.currentTarget.style.minHeight = "40px";
                              }}
                              onLoad={() => {
                                if (near.current) bottom();
                              }}
                            />
                          </button>
                        )}
                      </div>
                      <div className="message-tools">
                        <button
                          aria-label={t("Reply") + " " + m.author}
                          onClick={() => {
                            setReply(m);
                            document
                              .querySelector<HTMLTextAreaElement>("textarea")
                              ?.focus();
                          }}
                        >
                          <Reply size={14} />
                          {t("Reply")}
                        </button>
                        <button
                          aria-label={t("Message link")}
                          onClick={() => {
                            history.replaceState(
                              null,
                              "",
                              `?room=${m.roomId}&message=${m.id}`,
                            );
                            void navigator.clipboard
                              ?.writeText(location.href)
                              .catch(() => {});
                          }}
                        >
                          <Link size={13} />
                        </button>
                      </div>
                    </div>
                  </article>
                </Fragment>
              ))}
            </div>
            {(newCount > 0 || contextMode) && (
              <button
                className="new-messages"
                onClick={() => {
                  if (contextMode) choose(roomId);
                  else bottom();
                }}
              >
                <ArrowDown size={15} />
                {contextMode
                  ? t("Jump to latest")
                  : newCount + " " + t("New messages")}
              </button>
            )}
            {room && (
              <div className="composer-area">
                {reply && (
                  <div className="reply-preview">
                    <Reply size={16} />
                    <div>
                      {t("Replying to")} <b>{reply.author}</b>
                      <small>{reply.text || t("Shared image")}</small>
                    </div>
                    <button
                      aria-label={t("Cancel")}
                      onClick={() => setReply(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}
                {image && (
                  <div className="attachment">
                    <img src={image} alt={t("Selected image")} />
                    <button onClick={() => setImage("")}>{t("Remove")}</button>
                  </div>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send();
                  }}
                >
                  <textarea
                    aria-label={t("Write a message")}
                    placeholder={t("Write a message") + "…"}
                    value={text}
                    disabled={sending}
                    maxLength={4000}
                    onChange={(e) => draft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing &&
                        e.keyCode !== 229
                      ) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                  />
                  <div className="composer-actions">
                    <label className="file-button" title={t("Attach image")}>
                      <Paperclip size={19} />
                      <input
                        aria-label={t("Attach image")}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={sending}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (!f) return;
                          if (f.size > 2 * 1024 * 1024) {
                            setError("IMAGE_TOO_LARGE");
                            return;
                          }
                          if (
                            !["image/png", "image/jpeg", "image/webp"].includes(
                              f.type,
                            )
                          ) {
                            setError("INVALID_IMAGE");
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => setImage(String(reader.result));
                          reader.readAsDataURL(f);
                        }}
                      />
                    </label>
                    <span>{text.length}/4000</span>
                    <button
                      className="primary"
                      disabled={sending || (!text.trim() && !image)}
                    >
                      <Send size={16} />
                      {t(sending ? "Sending…" : "Send")}
                    </button>
                  </div>
                </form>
                <small className="composer-hint">
                  {t(
                    "Enter to send · Shift+Enter for a new line · Images up to 2 MB",
                  )}
                </small>
              </div>
            )}
          </section>
          {details &&
            (compact ? (
              <Dialog title={t("Room details")} close={() => setDetails(false)}>
                <RoomDetails
                  room={room}
                  messages={messages}
                  lang={prefs.lang}
                />
              </Dialog>
            ) : (
              <aside className="details">
                <button
                  className="close-details"
                  aria-label={t("Close")}
                  onClick={() => setDetails(false)}
                >
                  <X size={17} />
                </button>
                <RoomDetails
                  room={room}
                  messages={messages}
                  lang={prefs.lang}
                />
              </aside>
            ))}
        </div>
      </main>
      {modal === "room" && (
        <Dialog title={t("New room")} close={() => setModal(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const r = await api<Room>("/rooms", {
                  name: newName,
                  description,
                });
                await refreshRooms();
                choose(r.id);
                setNewName("");
                setDescription("");
                setModal(null);
              } catch (e) {
                fail(e);
              }
            }}
          >
            <label>
              {t("Room name")}
              <input
                autoFocus
                required
                maxLength={50}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label>
              {t("Description")}
              <textarea
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="error">
                {t(error)}
              </p>
            )}
            <button className="primary">{t("Create room")}</button>
          </form>
        </Dialog>
      )}
      {modal === "settings" && (
        <Dialog title={user.username} close={() => setModal(null)}>
          <p>
            {t(
              "This tab has its own participant ID. Browser preferences and room favorites are shared locally.",
            )}
          </p>
          <label>
            {t("Theme")}
            <select
              value={prefs.theme}
              onChange={(e) =>
                setPrefs({
                  ...prefs,
                  theme: e.target.value as typeof prefs.theme,
                })
              }
            >
              {(["system", "light", "dark"] as const).map((v) => (
                <option value={v} key={v}>
                  {t(
                    v === "system"
                      ? "System"
                      : v === "light"
                        ? "Light"
                        : "Dark",
                  )}
                </option>
              ))}
            </select>
          </label>
          <p>
            {user.name} · @{user.username}
          </p>
          <button
            onClick={() =>
              void onLogout().catch((e) => {
                fail(e);
                setModal(null);
              })
            }
          >
            {t("Sign out")}
          </button>
        </Dialog>
      )}
      {modal === "image" && (
        <Dialog title={t("Shared image")} close={() => setModal(null)}>
          <img className="zoom" src={zoom} alt={t("Shared image")} />
        </Dialog>
      )}
    </div>
  );
}
