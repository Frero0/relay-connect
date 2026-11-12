# Verification record — Relay Connect

This report describes the implementation and tests in project 29. It does not reuse Relay's test results or screenshots as evidence for Relay Connect.

## Environment and clean installation

Tested on Linux with Node.js 22.22.1 and headless system Google Chrome. Node 22 emits its SQLite experimental-feature warning.

`npm ci --offline --cache /tmp/connect-npm-cache` was attempted and **did not pass**: the execution sandbox rejected esbuild's postinstall binary invocation with `spawnSync ... EPERM`. A separate clean installation was then performed from an empty project `node_modules` using the committed lockfile and a dedicated cache:

```bash
npm install --offline --cache /tmp/connect-npm-cache
```

That installation succeeded and npm reported **zero known vulnerabilities**. The normal documented/CI setup remains `npm ci`; the sandbox failure is not represented as a successful CI installation. No dependency replacement ran concurrently with the final verification suites.

## Checks

- `npm run typecheck`: strict checks for frontend, backend and test sources.
- `npm run lint`: ESLint across the project.
- `npm test`: four scenario groups with multiple API/state assertions, temporary storage and real loopback sockets.
- `npm run build`: Vite frontend plus compiled Node backend.
- `npm test -- --browser`: isolated authenticated clients and real WebRTC transports with controlled media.

All checks above passed after the clean installation. CI is prepared with no deployment; no remote run or publication is claimed.

## Authentication, chat and call-state tests

The server suite verifies anonymous API/upload access rejection, local registration and cookie flags, wrong credentials, exact-origin mutation rejection, session-derived authorship despite forged client identity, message deduplication, paginated history, server search/context, valid uploads and false-image rejection.

Authenticated Socket.IO clients exercise presence/room registration and call state transitions. A third account cannot accept, signal or end another call. Busy accounts cannot start a simultaneous competing call; a second tab cannot accept twice or terminate a call owned by the first. Synthetic SDP strings are used only to verify signaling authorization/forwarding, **not** to claim valid media negotiation.

The suite checks connection reports from both owning sockets before history timing starts, ended/declined/cancelled outcomes, stale events, duplicate end, actual shortened ring/setup timers, logout invalidation and expired-session socket closure. Startup recovery marks an interrupted call failed and inserts a typed conversation event. These tests use controlled timers/state and should not be confused with a real media call or an OS/network-failure test.

Snapshot import tests preserve original database bytes, source backup, message author/date and legacy identity; a new account sharing an author label does not become its owner. Existing targets are refused. Account-local draft/read namespaces and storage failure are tested independently.

## Browser and media proof

The browser harness starts a production Node server with temporary storage and a freshly generated fictional seed. It opens three isolated browser contexts: Alex, Jamie and a separately registered third account. It never opens personal browser profiles or physical capture devices.

Verified flows include:

- English-first startup despite an Italian browser locale; local login/registration and room presence.
- Authenticated message exchange without reload, quoted reply, image upload, server search and result/deep-link reopening.
- Explicit device preview and audio/video call initiation/acceptance.
- **Real native RTCPeerConnection transport** with browser-synthetic microphone/camera sources. Receiver tracks exist in both clients, inbound RTP bytes increase and decoded video frames increase. One recorded run observed two receiver tracks per peer and more than 20 KB of received media with seven decoded frames during the initial check; exact counters vary by run.
- A third browser sends a forged call-ending packet over its own authenticated WebSocket and receives `FORBIDDEN`; the call continues.
- Chat remains usable while a call is minimized; restoring the call view preserves the peer connection.
- **Simulated screen capture** returns a 640×360 animated canvas stream. It goes through the actual video sender/peer connection; the remote client receives that resolution and additional media bytes. The audio-first call repeats this screen-reception check.
- Normal end closes peer connections and stops captured tracks. A deliberately delayed getUserMedia result after cancellation is stopped rather than reactivating devices.
- Changing accounts in the same browser does not reveal the previous account's draft; signing back into that account restores it.
- Italian persists after reload. Mobile document width is checked at 390 px. Screenshots are generated from this implementation.
- No unexpected page/console errors in the successful browser workflow. No SDP, ICE candidates or network addresses are printed by the test diagnostics; only connection states and media counters are reported.

The harness polls actual stats through `getStats()`. A signaling `call accepted` event alone is not a pass. Initial media tests exposed duplicated transceivers and were corrected; only subsequent successful runs are reported here.

## Media/network coverage matrix

| Level                                                         | Result                                                      |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| Server signaling with synthetic SDP                           | Verified for authorization/state forwarding; no media claim |
| Real WebRTC with synthetic camera/microphone                  | Verified between isolated clients on one computer           |
| Physical microphone/camera                                    | **Not tested**                                              |
| Canvas-simulated screen capture sent to remote                | Verified, including audio-first calls                       |
| Real browser screen picker / desktop selection                | **Not tested**; no personal desktop capture performed       |
| Multiple contexts on the same computer                        | Verified                                                    |
| Separate devices on the same LAN                              | **Not tested**                                              |
| Different networks/NAT combinations                           | **Not tested**                                              |
| TURN forced relay / real ICE services                         | **Not tested**; no infrastructure configured                |
| Physical mobile devices / virtual keyboards                   | **Not tested**; responsive Chrome viewport only             |
| Safari/Firefox, physical IME, full assistive-technology audit | **Not tested**                                              |

Only synthetic sources appear in call/preparation/screen screenshots. No claim of Internet calling, verified TURN, physical-device capture or real screen-selection behavior is made.

## Storage and publication

Development, production and demo have project-local directories; automated tests use temporary directories. `CONNECT_STORAGE` is distinct from Relay's environment setting. No original Relay database, conversations, credentials or preferences were read automatically or copied into seeds.

No remote repository was created and no push/deploy was performed. Public hosting, port exposure and external service configuration remain outside this phase. The unauthenticated project 24 was left unchanged.
