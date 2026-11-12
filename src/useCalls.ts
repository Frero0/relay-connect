import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { Call, User, Presence } from "./types";
import { api, Failure } from "./api";
import { MediaPeer, stopStream } from "./MediaPeer";
import type { Key } from "./i18n";
export function useCalls(user: User, roomId: string) {
  const [presence, setPresence] = useState<Presence[]>([]),
    [call, setCall] = useState<Call | null>(null),
    [phase, setPhase] = useState("idle"),
    [local, setLocal] = useState<MediaStream | null>(null),
    [remote, setRemote] = useState<MediaStream | null>(null),
    [error, setError] = useState<Key | null>(null),
    [devices, setDevices] = useState<MediaDeviceInfo[]>([]),
    [mic, setMic] = useState(true),
    [camera, setCamera] = useState(false),
    [sharing, setSharing] = useState(false),
    [screen, setScreen] = useState<MediaStream | null>(null),
    [panel, setPanel] = useState(true),
    [owner, setOwner] = useState(false),
    [target, setTarget] = useState<Presence | null>(null),
    [mode, setMode] = useState<"audio" | "video">("video"),
    [socketReady, setSocketReady] = useState(false);
  const action = useRef(false);
  const socket = useRef<Socket | null>(null),
    peer = useRef<MediaPeer | null>(null),
    localRef = useRef<MediaStream | null>(null),
    display = useRef<MediaStream | null>(null),
    epoch = useRef(0),
    callRef = useRef<Call | null>(null),
    owned = useRef(false),
    queued = useRef<Parameters<MediaPeer["receive"]>[0][]>([]),
    readyEpoch = useRef(0);
  callRef.current = call;
  function cleanup() {
    epoch.current++;
    readyEpoch.current++;
    peer.current?.close();
    peer.current = null;
    stopStream(localRef.current);
    stopStream(display.current);
    localRef.current = null;
    display.current = null;
    setLocal(null);
    setRemote(null);
    setSharing(false);
    setScreen(null);
    queued.current = [];
    owned.current = false;
    setOwner(false);
  }
  async function request(event: string, body: unknown) {
    if (!socket.current?.connected) throw new Failure("NETWORK");
    const result = await socket.current.timeout(6000).emitWithAck(event, body);
    if (result.error) throw new Failure(result.error);
    return result.value;
  }
  function fail(e: unknown) {
    setError(e instanceof Failure ? e.code : "MEDIA_ERROR");
  }
  async function ready(id: string, initiator: boolean) {
    const generation = ++readyEpoch.current;
    owned.current = true;
    setOwner(true);
    setPhase("connecting");
    try {
      const config = await api<RTCConfiguration>("/ice");
      if (generation !== readyEpoch.current || callRef.current?.id !== id)
        return;
      peer.current = new MediaPeer(
        config,
        localRef.current || new MediaStream(),
        initiator,
        (data) => {
          void request("call:signal", { id, data }).catch(fail);
        },
        (state) => {
          if (state === "connected") {
            setPhase("connected");
            void request("call:connected", { id }).catch(fail);
          } else if (state === "failed") {
            void end(true);
          } else if (state === "disconnected") setPhase("reconnecting");
        },
        (stream) => setRemote(new MediaStream(stream.getTracks())),
      );
      for (const data of queued.current) void peer.current.receive(data);
      queued.current = [];
    } catch (e) {
      fail(e);
      void end(true);
    }
  }
  useEffect(() => {
    const s = io({ transports: ["websocket"] });
    socket.current = s;
    s.on("connect", () => {
      setSocketReady(true);
      if (roomId) s.emit("room", roomId);
    });
    s.on("disconnect", (reason) => {
      if (reason === "io server disconnect")
        window.dispatchEvent(new Event("session-expired"));
      setSocketReady(false);
      cleanup();
      setPhase("failed");
    });
    s.on("connect_error", (e) => {
      setSocketReady(false);
      if (e.message === "UNAUTHORIZED")
        window.dispatchEvent(new Event("session-expired"));
    });
    s.on("presence", setPresence);
    s.on("call:state", (c: Call) => {
      if (c.caller !== user.id && c.callee !== user.id) return;
      setCall(c);
      callRef.current = c;
      if (c.state === "ended") {
        cleanup();
        setPhase(c.outcome === "failed" ? "failed" : "ended");
      } else if (c.state === "ringing")
        setPhase(c.callee === user.id ? "incoming" : "outgoing");
      else if (!owned.current) setPhase("other-tab");
    });
    s.on("call:ready", ({ id, initiator }) => void ready(id, initiator));
    s.on("call:signal", ({ id, data }) => {
      if (callRef.current?.id !== id) return;
      if (peer.current) void peer.current.receive(data);
      else queued.current.push(data);
    });
    return () => {
      s.disconnect();
      cleanup();
    };
  }, [user.id]);
  useEffect(() => {
    if (socket.current?.connected && roomId)
      socket.current.emit("room", roomId);
  }, [roomId]);
  async function media(video: boolean, audioId?: string, videoId?: string) {
    const n = ++epoch.current;
    setError(null);
    if (!isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError("INSECURE_MEDIA");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioId ? { deviceId: { exact: audioId } } : true,
        video: video
          ? videoId
            ? { deviceId: { exact: videoId } }
            : true
          : false,
      });
      if (n !== epoch.current) {
        stopStream(stream);
        return false;
      }
      stopStream(localRef.current);
      localRef.current = stream;
      setLocal(stream);
      setMic(true);
      setCamera(video);
      setDevices(await navigator.mediaDevices.enumerateDevices());
      return true;
    } catch (e) {
      if (n === epoch.current) {
        const name = (e as DOMException).name;
        setError(
          name === "NotAllowedError"
            ? "MEDIA_DENIED"
            : name === "NotFoundError"
              ? "MEDIA_MISSING"
              : name === "NotReadableError"
                ? "MEDIA_BUSY"
                : "MEDIA_ERROR",
        );
      }
      return false;
    }
  }
  function prepare(person: Presence, kind: "audio" | "video") {
    cleanup();
    setCall(null);
    callRef.current = null;
    setTarget(person);
    setMode(kind);
    setPhase("preparing");
    setPanel(true);
    setError(null);
  }
  async function start() {
    if (!target || !localRef.current || action.current) return;
    action.current = true;
    try {
      owned.current = true;
      setOwner(true);
      const c = (await request("call:start", {
        target: target.id,
        roomId,
        mode,
      })) as Call;
      setCall(c);
      callRef.current = c;
      setPhase("outgoing");
    } catch (e) {
      fail(e);
      cleanup();
      setPhase("failed");
    } finally {
      action.current = false;
    }
  }
  async function accept() {
    const c = callRef.current;
    if (!c || action.current) return;
    action.current = true;
    try {
      if (!(await media(c.mode === "video"))) return;
      owned.current = true;
      setOwner(true);
      await request("call:accept", { id: c.id });
    } catch (e) {
      fail(e);
      cleanup();
      setPhase("failed");
    } finally {
      action.current = false;
    }
  }
  async function end(failed = false) {
    const c = callRef.current;
    const wasOwner = owned.current;
    cleanup();
    setPhase(failed ? "failed" : "ended");
    if (c && wasOwner)
      try {
        await request("call:end", { id: c.id, failed });
      } catch (e) {
        fail(e);
      }
  }
  async function decline() {
    const c = callRef.current;
    if (!c) return;
    try {
      await request("call:decline", { id: c.id });
    } catch (e) {
      fail(e);
    }
    cleanup();
    setPhase("ended");
  }
  async function toggleCamera() {
    if (!peer.current) return;
    const old = localRef.current?.getVideoTracks()[0];
    if (old) {
      old.enabled = !old.enabled;
      setCamera(old.enabled);
      return;
    }
    const n = epoch.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (n !== epoch.current) {
        stopStream(stream);
        return;
      }
      const track = stream.getVideoTracks()[0];
      localRef.current?.addTrack(track);
      await peer.current.video.replaceTrack(track);
      setCamera(true);
      setLocal(new MediaStream(localRef.current!.getTracks()));
    } catch (e) {
      fail(e);
    }
  }
  function toggleMic() {
    for (const t of localRef.current?.getAudioTracks() || []) t.enabled = !mic;
    setMic(!mic);
  }
  async function stopShare() {
    const active = display.current;
    display.current = null;
    stopStream(active);
    const track = localRef.current?.getVideoTracks()[0] || null;
    try {
      await peer.current?.video.replaceTrack(track);
    } catch (e) {
      fail(e);
    }
    setSharing(false);
    setScreen(null);
  }
  async function share() {
    if (display.current) {
      await stopShare();
      return;
    }
    const n = epoch.current;
    try {
      if (!navigator.mediaDevices.getDisplayMedia)
        throw new Failure("SCREEN_UNSUPPORTED");
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      if (n !== epoch.current || !peer.current) {
        stopStream(stream);
        return;
      }
      const track = stream.getVideoTracks()[0];
      try {
        await peer.current.video.replaceTrack(track);
      } catch (e) {
        stopStream(stream);
        throw e;
      }
      display.current = stream;
      track.onended = () => void stopShare();
      setSharing(true);
      setScreen(stream);
    } catch (e) {
      fail(e);
    }
  }
  return {
    presence,
    call,
    phase,
    local,
    remote,
    error,
    devices,
    mic,
    camera,
    sharing,
    screen,
    panel,
    setPanel,
    owner,
    target,
    mode,
    socketReady,
    prepare,
    media,
    start,
    accept,
    decline,
    end,
    share,
    toggleMic,
    toggleCamera,
    cancel: () => {
      cleanup();
      setPhase("idle");
    },
    peer,
  };
}
