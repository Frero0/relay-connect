import { useState, useEffect, useRef } from "react";
import type { Room, Message, Page } from "./types";
import { api, Failure } from "./api";
import { translate, type Key } from "./i18n";
import { drafts as loadDrafts, seenRooms, write, preferences } from "./local";
export function useRelay(user: import("./types").User) {
  const [prefs, setPrefs] = useState(preferences),
    [me] = useState({ id: "account-" + user.id, name: user.name }),
    [rooms, setRooms] = useState<Room[]>([]),
    [roomId, setRoomId] = useState(
      () => new URLSearchParams(location.search).get("room") || "",
    ),
    [messages, setMessages] = useState<Message[]>([]),
    [cursor, setCursor] = useState<number | null>(null),
    [contextMode, setContextMode] = useState(
      () => !!new URLSearchParams(location.search).get("message"),
    ),
    [drafts, setDrafts] = useState(() => loadDrafts(user.id)),
    [seen, setSeen] = useState(() => seenRooms(user.id)),
    [image, setImage] = useState(""),
    [reply, setReply] = useState<Message | null>(null),
    [error, setError] = useState<Key | null>(null),
    [connection, setConnection] = useState<Key>("Reconnecting…"),
    [sending, setSending] = useState(false),
    [roomSearch, setRoomSearch] = useState(""),
    [modal, setModal] = useState<"name" | "room" | "settings" | "image" | null>(
      null,
    ),
    [newName, setNewName] = useState(""),
    [description, setDescription] = useState(""),
    [details, setDetails] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [query, setQuery] = useState(""),
    [global, setGlobal] = useState(false),
    [results, setResults] = useState<Page | null>(null),
    [highlight, setHighlight] = useState(""),
    [newCount, setNewCount] = useState(0),
    [storageWarning, setStorageWarning] = useState(false),
    [zoom, setZoom] = useState("");
  const t = translate(prefs.lang),
    room = rooms.find((r) => r.id === roomId),
    text = drafts[roomId] || "";
  const scroll = useRef<HTMLDivElement>(null),
    near = useRef(true),
    request = useRef<{ fingerprint: string; id: string } | null>(null),
    generation = useRef(0),
    searchGeneration = useRef(0),
    heartbeat = useRef(Date.now()),
    loaded = useRef(0),
    busy = useRef(false);
  const current = useRef({ roomId, contextMode });
  current.current = { roomId, contextMode };
  const fail = (e: unknown) =>
    setError(e instanceof Failure ? e.code : "SERVER_ERROR");
  function localSave(key: string, value: unknown, session = false) {
    if (!write(key, value, session, user.id)) setStorageWarning(true);
  }
  function bottom() {
    requestAnimationFrame(() => {
      scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
      near.current = true;
      setNewCount(0);
    });
  }
  async function refreshRooms() {
    try {
      setRooms((await api<{ items: Room[] }>("/rooms")).items);
    } catch (e) {
      fail(e);
    }
  }
  async function loadRoom(id: string, messageId?: string) {
    setContextMode(!!messageId);
    current.current = { roomId: id, contextMode: !!messageId };
    const n = ++generation.current;
    try {
      const page = await api<Page>(
        messageId
          ? `/messages/${encodeURIComponent(messageId)}/context`
          : `/rooms/${encodeURIComponent(id)}/messages`,
      );
      if (n !== generation.current) return;
      if (
        messageId &&
        page.items.find((m) => m.id === messageId)?.roomId !== id
      )
        throw new Failure("NOT_FOUND");
      setMessages(page.items);
      setCursor(page.cursor);
      setContextMode(!!messageId);
      setHighlight(messageId || "");
      setNewCount(0);
      loaded.current = page.items.at(-1)?.seq || 0;
      near.current = true;
      if (messageId)
        requestAnimationFrame(() =>
          document
            .getElementById("m-" + messageId)
            ?.scrollIntoView({ block: "center" }),
        );
      else bottom();
      setError(null);
    } catch (e) {
      if (n === generation.current) {
        setMessages([]);
        fail(e);
      }
    }
  }
  function choose(id: string, messageId?: string) {
    setRoomId(id);
    setReply(null);
    setImage("");
    setResults(null);
    setSearchOpen(false);
    history.pushState(
      null,
      "",
      `?room=${encodeURIComponent(id)}${messageId ? "&message=" + encodeURIComponent(messageId) : ""}`,
    );
    void loadRoom(id, messageId);
  }
  useEffect(() => {
    void refreshRooms();
    const pop = () => {
      const p = new URLSearchParams(location.search);
      setRoomId(p.get("room") || "");
      if (p.get("room"))
        void loadRoom(p.get("room")!, p.get("message") || undefined);
    };
    addEventListener("popstate", pop);
    const p = new URLSearchParams(location.search);
    if (p.get("room"))
      void loadRoom(p.get("room")!, p.get("message") || undefined);
    return () => removeEventListener("popstate", pop);
  }, []);
  useEffect(() => {
    document.documentElement.lang = prefs.lang;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      (document.documentElement.dataset.theme =
        prefs.theme === "system"
          ? system.matches
            ? "dark"
            : "light"
          : prefs.theme);
    apply();
    system.addEventListener("change", apply);
    localSave("preferences", prefs);
    return () => system.removeEventListener("change", apply);
  }, [prefs]);
  useEffect(() => {
    let source: EventSource;
    const sync = () => {
      void refreshRooms();
      const c = current.current;
      if (c.roomId && !c.contextMode) {
        if (near.current) void loadRoom(c.roomId);
        else {
          setContextMode(true);
          setNewCount((x) => x + 1);
        }
      }
    };
    const connect = () => {
      source?.close();
      source = new EventSource("/api/events");
      source.addEventListener("sync", () => {
        heartbeat.current = Date.now();
        setConnection("Connected");
        sync();
      });
      source.addEventListener("heartbeat", () => {
        heartbeat.current = Date.now();
        setConnection("Connected");
      });
      source.addEventListener("change", async (e) => {
        heartbeat.current = Date.now();
        const event = JSON.parse((e as MessageEvent).data);
        if (event.version !== 1) return;
        void refreshRooms();
        const c = current.current;
        if (event.kind === "message" && event.roomId === c.roomId) {
          if (c.contextMode) {
            setNewCount((x) => x + 1);
            return;
          }
          const n = generation.current;
          try {
            const page = await api<Page>(`/rooms/${c.roomId}/messages`);
            if (n !== generation.current) return;
            const fresh = page.items.filter((m) => m.seq > loaded.current);
            if (
              page.cursor &&
              page.items[0]?.seq > loaded.current &&
              fresh.length === 40
            ) {
              setContextMode(true);
              setNewCount((x) => x + fresh.length);
              return;
            }
            if (!fresh.length) return;
            loaded.current = Math.max(
              loaded.current,
              ...fresh.map((m) => m.seq),
            );
            setMessages((old) => [
              ...old,
              ...fresh.filter((m) => !old.some((o) => o.id === m.id)),
            ]);
            if (near.current && document.visibilityState === "visible")
              bottom();
            else setNewCount((x) => x + fresh.length);
          } catch (e) {
            fail(e);
          }
        }
      });
      source.onerror = () => setConnection("Reconnecting…");
    };
    connect();
    const active = () => {
      if (document.visibilityState === "visible") {
        setConnection("Syncing…");
        connect();
      }
    };
    document.addEventListener("visibilitychange", active);
    window.addEventListener("online", active);
    const timer = setInterval(() => {
      if (Date.now() - heartbeat.current > 45000) {
        setConnection("Reconnecting…");
        connect();
      }
    }, 15000);
    return () => {
      source.close();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", active);
      window.removeEventListener("online", active);
    };
  }, []);
  useEffect(() => {
    if (
      !roomId ||
      document.visibilityState !== "visible" ||
      !near.current ||
      contextMode
    )
      return;
    const max = messages.at(-1)?.seq;
    if (max && max > (seen[roomId] || 0)) {
      const next = { ...seen, [roomId]: max };
      setSeen(next);
      localSave("seen", next, true);
    }
  }, [messages, roomId, newCount, contextMode, seen]);
  function draft(value: string) {
    setDrafts((previous) => {
      const next = { ...previous, [roomId]: value };
      localSave("drafts", next, true);
      return next;
    });
  }
  async function send() {
    if (busy.current || !room || !me.name || (!text.trim() && !image)) return;
    busy.current = true;
    setSending(true);
    setError(null);
    const fingerprint = JSON.stringify([roomId, text, image, reply?.id, me.id]);
    if (request.current?.fingerprint !== fingerprint)
      request.current = { fingerprint, id: crypto.randomUUID() };
    try {
      await api<Message>("/messages", {
        roomId,
        participantId: me.id,
        author: me.name,
        text,
        image,
        replyId: reply?.id,
        requestId: request.current.id,
      });
      draft("");
      request.current = null;
      await refreshRooms();
      if (current.current.roomId === roomId) {
        setImage("");
        setReply(null);
        await loadRoom(roomId);
        bottom();
      }
    } catch (e) {
      fail(e);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }
  async function earlier() {
    if (!cursor || !scroll.current) return;
    const height = scroll.current.scrollHeight,
      top = scroll.current.scrollTop,
      id = roomId,
      n = generation.current;
    try {
      const page = await api<Page>(`/rooms/${id}/messages?before=${cursor}`);
      if (n !== generation.current) return;
      setMessages((old) => [
        ...page.items.filter((m) => !old.some((x) => x.id === m.id)),
        ...old,
      ]);
      setCursor(page.cursor);
      requestAnimationFrame(() => {
        if (scroll.current)
          scroll.current.scrollTop = top + scroll.current.scrollHeight - height;
      });
    } catch (e) {
      fail(e);
    }
  }
  async function search(before?: number) {
    if (query.trim().length < 2) {
      setError("INVALID_INPUT");
      return;
    }
    const n = ++searchGeneration.current;
    try {
      const page = await api<Page>(
        `/search?q=${encodeURIComponent(query.trim())}${!global && roomId ? "&room=" + roomId : ""}${before ? "&before=" + before : ""}`,
      );
      if (n === searchGeneration.current)
        setResults((old) =>
          before && old
            ? { ...page, items: [...old.items, ...page.items] }
            : page,
        );
    } catch (e) {
      fail(e);
    }
  }
  return {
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
    localSave,
    refreshRooms,
    choose,
    draft,
    send,
    earlier,
    search,
  };
}
