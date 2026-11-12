export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}
export class MediaPeer {
  pc: RTCPeerConnection;
  remote = new MediaStream();
  video!: RTCRtpSender;
  audio!: RTCRtpSender;
  making = false;
  ignore = false;
  candidates: RTCIceCandidateInit[] = [];
  chain: Promise<void> = Promise.resolve();
  closed = false;
  timer?: ReturnType<typeof setTimeout>;
  constructor(
    config: RTCConfiguration,
    local: MediaStream,
    public initiator: boolean,
    public signal: (data: unknown) => void,
    public changed: (state: RTCPeerConnectionState) => void,
    public incoming: (stream: MediaStream) => void,
  ) {
    this.pc = new RTCPeerConnection(config);
    if (initiator) {
      this.audio = this.pc.addTransceiver("audio", {
        direction: "sendrecv",
      }).sender;
      this.video = this.pc.addTransceiver("video", {
        direction: "sendrecv",
      }).sender;
    }
    this.pc.ontrack = (e) => {
      if (!this.remote.getTracks().some((t) => t.id === e.track.id))
        this.remote.addTrack(e.track);
      this.incoming(this.remote);
    };
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.signal({ candidate: e.candidate.toJSON() });
    };
    this.pc.onconnectionstatechange = () => {
      clearTimeout(this.timer);
      this.changed(this.pc.connectionState);
      if (this.pc.connectionState === "disconnected")
        this.timer = setTimeout(() => this.changed("failed"), 10000);
    };
    if (initiator)
      void Promise.all([
        this.audio.replaceTrack(local.getAudioTracks()[0] || null),
        this.video.replaceTrack(local.getVideoTracks()[0] || null),
      ])
        .then(() => {
          this.pc.onnegotiationneeded = () => void this.offer();
          void this.offer();
        })
        .catch(() => {
          if (!this.closed) this.changed("failed");
        });
    this.local = local;
  }
  local: MediaStream;

  async offer() {
    if (this.closed || this.making || this.pc.signalingState !== "stable")
      return;
    try {
      this.making = true;
      await this.pc.setLocalDescription();
      if (!this.closed)
        this.signal({ description: this.pc.localDescription!.toJSON() });
    } catch {
      if (!this.closed) this.changed("failed");
    } finally {
      this.making = false;
    }
  }
  receive(data: {
    description?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
  }) {
    this.chain = this.chain
      .then(async () => {
        if (this.closed) return;
        if (data.description) {
          const collision =
            data.description.type === "offer" &&
            (this.making || this.pc.signalingState !== "stable");
          this.ignore = this.initiator && collision;
          if (this.ignore) return;
          await this.pc.setRemoteDescription(data.description);
          if (!this.initiator && !this.audio) {
            const transceivers = this.pc.getTransceivers();
            const audio = transceivers.find(
                (t) => t.receiver.track.kind === "audio",
              )!,
              video = transceivers.find(
                (t) => t.receiver.track.kind === "video",
              )!;
            audio.direction = "sendrecv";
            video.direction = "sendrecv";
            this.audio = audio.sender;
            this.video = video.sender;
            await this.audio.replaceTrack(
              this.local.getAudioTracks()[0] || null,
            );
            await this.video.replaceTrack(
              this.local.getVideoTracks()[0] || null,
            );
          }

          for (const c of this.candidates) await this.pc.addIceCandidate(c);
          this.candidates = [];
          if (data.description.type === "offer") {
            await this.pc.setLocalDescription();
            this.signal({ description: this.pc.localDescription!.toJSON() });
          }
        } else if (data.candidate) {
          if (this.ignore) return;
          if (this.pc.remoteDescription)
            await this.pc.addIceCandidate(data.candidate);
          else this.candidates.push(data.candidate);
        }
      })
      .catch(() => {
        if (!this.closed && !this.ignore) this.changed("failed");
      });
    return this.chain;
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.pc.ontrack = null;
    this.pc.onicecandidate = null;
    this.pc.onnegotiationneeded = null;
    this.pc.onconnectionstatechange = null;
    this.pc.close();
    stopStream(this.remote);
  }
}
