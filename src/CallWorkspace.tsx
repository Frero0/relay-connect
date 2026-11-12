import { useEffect, useRef, useState } from "react";
import {
  Phone,
  Video,
  Mic,
  MicOff,
  VideoOff,
  Monitor,
  PhoneOff,
  MessageSquare,
  X,
} from "lucide-react";
import CallHistory from "./CallHistory";
import Dialog from "./Dialog";
import type { useCalls } from "./useCalls";
import type { User } from "./types";
import { translate, type Lang } from "./i18n";
function VideoStream({
  stream,
  muted = false,
  label,
  playLabel,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  label: string;
  playLabel: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let cancelled = false;
    setBlocked(false);
    setHasVideo(false);
    v.srcObject = stream;
    if (stream)
      void v
        .play()
        .then(() => {
          if (!cancelled) setBlocked(false);
        })
        .catch((e) => {
          if (!cancelled && e.name !== "AbortError") setBlocked(true);
        });
    return () => {
      cancelled = true;
      v.srcObject = null;
    };
  }, [stream]);
  return (
    <div className="stream">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        aria-label={label}
        onLoadedData={() => setHasVideo(!!ref.current?.videoWidth)}
      />
      {(!stream || !hasVideo) && (
        <div className="stream-placeholder">
          <span>{label.slice(0, 1)}</span>
          <p>{label}</p>
        </div>
      )}
      {blocked && (
        <button
          onClick={() => {
            void ref.current
              ?.play()
              .then(() => setBlocked(false))
              .catch(() => setBlocked(true));
          }}
        >
          {playLabel} · ▶
        </button>
      )}
    </div>
  );
}
export default function CallWorkspace({
  calls: c,
  user,
  roomId,
  lang,
}: {
  calls: ReturnType<typeof useCalls>;
  user: User;
  roomId: string;
  lang: Lang;
}) {
  const t = translate(lang),
    [audio, setAudio] = useState(""),
    [video, setVideo] = useState(""),
    [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const others = c.presence.filter(
    (p) => p.id !== user.id && p.roomId === roomId,
  );
  const otherId = c.call
    ? c.call.caller === user.id
      ? c.call.callee
      : c.call.caller
    : c.target?.id;
  const other =
    c.presence.find((p) => p.id === otherId)?.name ||
    c.target?.name ||
    t("Participant");
  const duration = c.call?.connected
    ? Math.max(0, Math.floor((now - c.call.connected) / 1000))
    : 0;
  const active =
    ["connecting", "connected", "reconnecting"].includes(c.phase) && c.owner;
  return (
    <>
      <section className="presence-bar">
        <span className={"presence-state " + (c.socketReady ? "ready" : "")}>
          {t(c.socketReady ? "Workspace connected" : "Reconnecting…")}
        </span>
        <span>{t("In this room")}</span>
        {others.map((p) => (
          <div className="presence-person" key={p.id}>
            <b>{p.name}</b>
            <small>{t(p.busy ? "Busy" : "Available")}</small>
            <button
              aria-label={t("Audio call") + " " + p.name}
              disabled={
                !c.socketReady ||
                p.busy ||
                !["idle", "ended", "failed"].includes(c.phase)
              }
              onClick={() => c.prepare(p, "audio")}
            >
              <Phone size={15} />
            </button>
            <button
              aria-label={t("Video call") + " " + p.name}
              disabled={
                !c.socketReady ||
                p.busy ||
                !["idle", "ended", "failed"].includes(c.phase)
              }
              onClick={() => c.prepare(p, "video")}
            >
              <Video size={16} />
            </button>
          </div>
        ))}
        {!others.length && (
          <small>{t("No other participants in this room")}</small>
        )}
      </section>
      <CallHistory lang={lang} />
      {c.error && (
        <div className="error" role="alert">
          {t(c.error)}
        </div>
      )}
      {c.phase === "preparing" && (
        <Dialog title={t("Prepare your call")} close={c.cancel}>
          <p>
            {t("Only you and the selected participant join this call.")} ·{" "}
            {other}
          </p>
          <VideoStream
            playLabel={t("Enable audio")}
            stream={c.local}
            muted
            label={user.name}
          />
          <label>
            {t("Microphone")}
            <select value={audio} onChange={(e) => setAudio(e.target.value)}>
              <option value="">{t("Default device")}</option>
              {c.devices
                .filter((d) => d.kind === "audioinput")
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || t("Microphone")}
                  </option>
                ))}
            </select>
          </label>
          {c.mode === "video" && (
            <label>
              {t("Camera")}
              <select value={video} onChange={(e) => setVideo(e.target.value)}>
                <option value="">{t("Default device")}</option>
                {c.devices
                  .filter((d) => d.kind === "videoinput")
                  .map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || t("Camera")}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <p>
            {t(
              "Device labels appear after permission. No media is sent before the call is accepted.",
            )}
          </p>
          {c.error && (
            <p className="error" role="alert">
              {t(c.error)}
            </p>
          )}
          <div className="actions">
            <button
              onClick={() => void c.media(c.mode === "video", audio, video)}
            >
              {t("Enable preview")}
            </button>
            <button
              className="primary"
              disabled={!c.local}
              onClick={() => void c.start()}
            >
              {t("Start call")}
            </button>
          </div>
        </Dialog>
      )}
      {c.phase === "incoming" && (
        <Dialog title={t("Incoming call")} close={() => void c.decline()}>
          <div className="incoming-avatar">{other[0]}</div>
          <h2>{other}</h2>
          <p>
            {t(c.call?.mode === "audio" ? "Audio call" : "Video call")} ·{" "}
            {t("Only you and the selected participant join this call.")}
          </p>
          {c.error && (
            <p className="error" role="alert">
              {t(c.error)}
            </p>
          )}
          <div className="actions">
            <button className="danger" onClick={() => void c.decline()}>
              {t("Decline")}
            </button>
            <button className="primary" onClick={() => void c.accept()}>
              {t("Accept")}
            </button>
          </div>
        </Dialog>
      )}
      {c.phase === "outgoing" && (
        <div className="calling-banner">
          <Phone size={17} />
          {t("Calling")} {other}
          <button disabled={!c.owner} onClick={() => void c.end()}>
            {t("Cancel")}
          </button>
        </div>
      )}
      {c.phase === "other-tab" && (
        <p className="calling-banner">{t("Call active in another tab")}</p>
      )}
      {active && (
        <section className={"call-panel " + (!c.panel ? "minimized" : "")}>
          <div className="call-heading">
            <div>
              <b>{other}</b>
              <small>
                {t(
                  c.phase === "connected"
                    ? "Connected"
                    : c.phase === "reconnecting"
                      ? "Reconnecting…"
                      : "Connecting…",
                )}{" "}
                · {Math.floor(duration / 60)}:
                {String(duration % 60).padStart(2, "0")}
                {c.sharing ? " · " + t("Sharing screen") : ""}
              </small>
            </div>
            <button
              aria-label={t(c.panel ? "Return to chat" : "Show call")}
              onClick={() => c.setPanel(!c.panel)}
            >
              <MessageSquare size={18} />
              {t(c.panel ? "Return to chat" : "Show call")}
            </button>
          </div>
          {c.panel && (
            <div className="call-stage">
              <VideoStream
                playLabel={t("Enable audio")}
                stream={c.sharing ? c.screen : c.remote}
                muted={c.sharing}
                label={c.sharing ? t("Sharing screen") : other}
              />
              <div className="local-preview">
                <VideoStream
                  playLabel={t("Enable audio")}
                  stream={c.sharing ? c.remote : c.local}
                  muted={!c.sharing}
                  label={c.sharing ? other : t("You")}
                />
              </div>
              {c.call?.mode === "audio" && !c.camera && (
                <span className="audio-label">{t("Audio call")}</span>
              )}
            </div>
          )}
          <div className="call-controls">
            <button aria-pressed={!c.mic} onClick={c.toggleMic}>
              {c.mic ? <Mic size={18} /> : <MicOff size={18} />}{" "}
              {t(c.mic ? "Mute microphone" : "Microphone off")}
            </button>
            <button
              aria-pressed={!c.camera}
              disabled={c.sharing}
              onClick={() => void c.toggleCamera()}
            >
              {c.camera ? <Video size={18} /> : <VideoOff size={18} />}{" "}
              {t(c.camera ? "Turn camera off" : "Camera off")}
            </button>
            <button aria-pressed={c.sharing} onClick={() => void c.share()}>
              <Monitor size={18} />{" "}
              {t(c.sharing ? "Stop sharing" : "Share screen")}
            </button>
            <button className="danger" onClick={() => void c.end()}>
              <PhoneOff size={18} /> {t("End call")}
            </button>
          </div>
        </section>
      )}
      {["ended", "failed"].includes(c.phase) && c.call && (
        <div className="call-ended">
          <PhoneOff size={15} />
          {t(
            c.call.outcome === "declined"
              ? "Call declined"
              : c.call.outcome === "unanswered"
                ? "No answer"
                : c.call.outcome === "cancelled"
                  ? "Call cancelled"
                  : c.phase === "failed"
                    ? "Call failed"
                    : "Call ended",
          )}
          <button aria-label={t("Close")} onClick={c.cancel}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}
