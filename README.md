# Relay Connect — Team Chat & Calls

A self-hosted workspace that brings persistent room conversations and individual audio/video calls into the same interface. Built by [Federico Santorsola](https://github.com/Frero0).

Relay Connect evolves Relay's local chat into an authenticated workspace: account-backed identity, server-owned call state, real connection-based presence and native WebRTC media. Rooms are **common to all authenticated users**, not private. No commercial accounts, email service or API keys are needed for the local demo.

![Relay Connect chat with fictional accounts](docs/screenshots/chat.png)

## Features

- Local registration, login and logout with unique usernames, display names, password hashing and expiring server-side sessions.
- Persistent rooms, text messages, quoted replies, validated PNG/JPEG/WebP images and an accessible image viewer.
- Cursor-paginated history and indexed server search, with context loading and shareable room/message links.
- Per-account, per-tab drafts/read positions; browser-local room favorites, English/Italian and light/dark/system theme.
- Authenticated presence distinguishing workspace connectivity, the active room and call occupancy. Authors in old messages are explicitly not treated as a presence list.
- Individual audio or video calls started from the room participant list, without socket IDs.
- Explicit device preview and selection; independent microphone/camera controls; audio-only calls without camera access.
- Screen sharing with a dedicated stage, browser-stop handling and camera restoration, including calls that began audio-only.
- Persistent call controls and a minimized call view so chat stays usable while media continues.
- Essential server-derived call history and dedicated conversation events, with outcomes and duration separate from ringing time.

No group calls/SFU, recording, transcription, AI, push notifications, bank links, external account providers or cloud synchronization are implemented.

## Interface previews

### Device preparation

![Device preview using a synthetic camera](docs/screenshots/preparation.png)

### Connected call

![Real WebRTC connection carrying synthetic camera and microphone streams](docs/screenshots/call-synthetic.png)

### Screen sharing

![Synthetic canvas screen received through the real peer connection](docs/screenshots/screen-synthetic.png)

<img src="docs/screenshots/mobile.png" alt="Relay Connect mobile conversation" width="330" />

These are screenshots of this project's running production build. Accounts/conversations are fictional. Camera/microphone sources are browser-generated synthetic devices; the screen source is a simulated canvas stream. They are not photographs of real users or proof of physical-device/Internet connectivity. Screenshots and results from Relay were not reused as verification of Relay Connect.

## Run locally

Requirements: **Node.js 22.22.1 or newer**, npm and a current WebRTC-capable browser. The tested runtime is 22.22.1; its built-in SQLite module emits an experimental-feature warning. The lockfile includes native Sharp packages for supported platforms.

```bash
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:3029/**. Register a local account, create a room and invite a second local browser context to the same server address. No microphone or camera is requested when opening the app.

Development:

```bash
npm run dev
```

This builds and watches the Vite frontend plus the TypeScript Node server on one loopback origin. Refresh the browser after frontend rebuilds. Development and production storage are separate.

### Fictional demo and two accounts

```bash
npm run seed
CONNECT_STORAGE=.data/demo npm start
```

Build first. Seed refuses to overwrite an existing database. It creates fictional conversations, a local layout illustration and these **demo-only** accounts:

| Username     | Password              |
| ------------ | --------------------- |
| `alex_demo`  | `Demo-only-pass-2026` |
| `jamie_demo` | `Demo-only-pass-2026` |

No account/password is created by normal application startup. Never use demo credentials for a public service.

1. Open the demo in a normal window and a private/incognito window, or separate browsers.
2. Sign in as different demo users and open **Studio** in both.
3. Use the audio/video action beside the other participant's name.
4. Select **Enable preview** to request media permission, then **Start call**. The recipient explicitly accepts or declines.
5. Try mute, camera, screen sharing, Return to chat and End call. Sharing uses the browser's selector; system audio is not requested.

Audio calls request only a microphone. Device labels may remain generic until permission is granted. Playback blocked by the browser has a visible play action. Physical devices require your own explicit permission when testing outside the synthetic browser suite.

## Architecture

| Area                                         | Responsibility                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| React + TypeScript + Vite                    | Responsive workspace, centralized translations, account-aware local state and call controls            |
| `server/auth.ts`                             | Registration/login, scrypt hashes, opaque sessions, attempt limits and channel invalidation            |
| `server/server.ts`, `db.ts`, `migrations.ts` | Authorized HTTP chat APIs, parameterized SQLite queries, FTS5 search, schema versions and static files |
| `server/events.ts`                           | Targeted, versioned SSE chat invalidation/replay; no database snapshots or base64 events               |
| `server/calls.ts`                            | Socket.IO authentication, live presence, call ownership, transitions and signaling authorization       |
| `src/MediaPeer.ts`                           | Native offer/answer, trickle ICE, queued candidates, negotiation roles, remote tracks and teardown     |
| `src/useCalls.ts`, `CallWorkspace.tsx`       | Media permissions, device lifecycle, call state, screen replacement and persistent controls            |
| `server/attachments.ts`                      | Actual image decoding, size/pixel limits, metadata-stripped WebP files and failure cleanup             |
| `server/import-relay.ts`                     | Explicit import from a coherent copied snapshot; legacy authors remain legacy                          |

SSE continues to synchronize chat; Socket.IO is responsible for presence and calls. Sending a message does not create a second chat synchronization path. The production Node process serves the frontend, API, attachments and real-time endpoints.

### Authentication and data boundaries

Passwords use asynchronous **scrypt N=131072, r=8, p=1**, a random 16-byte salt and a 64-byte derived hash. Hash work is limited to two concurrent operations. Authentication attempts are limited to 12 per source IP per ten minutes; behind a reverse proxy this needs an explicit trusted-client/rate-limit design.

Session tokens are random 32-byte values; only their SHA-256 hashes and 12-hour expiry are stored in SQLite. Cookies are HttpOnly, SameSite=Strict and Secure when `CONNECT_ORIGIN` is HTTPS. Passwords/session tokens are never stored in localStorage. Login rotates the current session; logout revokes that session and its connected channels. Other independently logged-in sessions are separate.

HTTP mutations require the exact configured/local Origin and JSON content type. Chat APIs, uploads, SSE and Socket.IO require a valid session. Message identity comes from the session, not client `author` or account ID fields. Channel callbacks and signaling packets are re-authorized; expired/logout sessions lose their channels. Auth endpoints expose only login/registration/session status without private chat data.

Browser language/theme/favorites are origin-local preferences. Drafts and read positions additionally include the authenticated account ID and live in sessionStorage: reload retains them in that tab, closing it can discard them. Changing account does not reveal the previous account's drafts/read state. Stored legacy message authors never acquire account ownership merely by matching a display name.

### Calls and presence

Presence derives from authenticated Socket.IO connections, active room declarations and a 10-second heartbeat/10-second timeout, not message history. A participant can be connected to the workspace, present in a room and busy in a call. Multiple tabs are aggregated by account/room.

Each call has a UUID independent of socket IDs. The server reserves both accounts, locks acceptance to one receiving tab and accepts subsequent signaling/end operations only from the two owning sockets. Other tabs cannot terminate the accepted call. Simultaneous calls encounter the busy rule; stale/duplicate accept events are rejected. End is idempotent for the participants. Ringing expires after 45 seconds; connection setup after 30 seconds. Disconnect/logout ends owned calls coherently.

Client stages distinguish idle, device preparation, outgoing, incoming, connecting, connected, temporarily reconnecting and ended/failed. Connected is driven by `RTCPeerConnection.connectionState`, not offer/answer exchange. History duration starts only after **both owning clients report their actual WebRTC connection as connected**. This is client-reported transport state, not server inspection of media. End times/outcomes come from the server. Normal shutdown and interrupted-call recovery produce failed outcomes and typed call events.

A temporarily disconnected WebRTC transport gets ten seconds to recover; a signaling-owner disconnect fails the call. Explicitly call again after failure. Initial offer roles and collision handling avoid competing offers; candidates queue until the remote description exists. Both media sections are reserved so a screen can replace video even in an audio-first call. Media and screen requests have generation guards: late results after cancellation are stopped instead of reactivating devices.

Call history keeps at most 50 entries in the UI, including participants, requested/accepted/ended times, mode, outcome and duration. All authenticated users share room messages and call events; individual call media includes only the selected pair. SDP, ICE candidates and network addresses are forwarded transiently and are not persisted in normal history/logs.

## Storage and explicit Relay import

| Setting                                   | Default                                    |
| ----------------------------------------- | ------------------------------------------ |
| Development                               | `.data/development/` inside this project   |
| Production                                | `.data/production/` inside this project    |
| Demo seed                                 | `.data/demo/`                              |
| Override                                  | `CONNECT_STORAGE=/absolute/path`           |
| Port / binding                            | `PORT=3029`, `HOST=127.0.0.1`              |
| Public origin, when explicitly configured | `CONNECT_ORIGIN=https://your-host.example` |

Relay Connect never reads Relay's `RELAY_STORAGE` setting or opens the project's original database automatically. The source project was used read-only for relevant code/configuration/assets; `.git`, storage, installed dependencies and build output were not imported. Each project retains its own port and `relay-connect:` browser keys.

To import, first stop Relay cleanly and make a coherent **copy** of its storage directory, including uploads. The importer requires a new target, rejects an active/non-checkpointed WAL snapshot, checks database integrity/foreign keys, and preserves a `source-backup` before converting records:

```bash
npm run migrate -- /path/to/stopped-relay-copy /path/to/new-connect-storage
CONNECT_STORAGE=/path/to/new-connect-storage npm start
```

Valid room/message IDs, original author labels, timestamps and reply references are preserved; image references are checked and images decoded into new files. Imported authors receive `legacy-` identities, never authenticated ownership. No account/session is copied. Invalid imports fail rather than inventing replacement content; the original backup remains available for review. Targets cannot be silently overwritten or merged; reruns against an existing target are refused.

Back up a running deployment by stopping it cleanly and copying its **complete** storage directory, including uploads. Do not copy only the live SQLite main file while ignoring WAL/SHM. One server process should own each directory. Data, sessions, uploads, snapshots, logs and secrets are excluded from Git. Storage is not password-encrypted by this app.

## Optional ICE configuration

The local demo defaults to **no external ICE servers**. Host candidates can connect browser contexts on the same computer, as exercised by the test suite. This does not guarantee connectivity across devices, NATs or networks.

Configure URLs only on the backend, without hardcoded public providers:

```bash
CONNECT_ICE_URLS='["stun:your-stun.example:3478","turn:your-turn.example:3478"]' \
CONNECT_TURN_SECRET='your-server-side-shared-secret' \
CONNECT_STORAGE=/path/to/storage npm start
```

The placeholders are configuration examples, not supplied services. Protect environment secrets; do not commit them or put long-lived credentials in the frontend bundle. Authenticated `/api/ice` requests receive STUN configuration and, when TURN URLs are configured, ten-minute HMAC-SHA1 REST-style TURN credentials generated from the server secret. The TURN server must be configured for that shared-secret mechanism. `CONNECT_ICE_RELAY=1` forces relay policy for a deliberate TURN test. No TURN infrastructure is provided or verified by this release.

## Verification

```bash
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm test -- --browser
```

Tests use temporary SQLite/upload directories, fictional accounts and isolated browser contexts. The media suite instruments peer connections only within the test profile. It verifies real WebRTC receiver tracks, increasing inbound RTP bytes and decoded video frames, plus remote screen dimensions, rather than treating `call accepted` as proof of media.

See [docs/VERIFICATION.md](docs/VERIFICATION.md) for actual results, the clean-install environment limitation and distinctions between synthetic signaling, synthetic media, physical devices, screen selection and network/TURN coverage. CI runs checks and synthetic media tests with no deployment.

## Hosting and limits

This app requires a Node backend, persistent writable storage and Sharp-compatible native packages; **GitHub Pages cannot host the complete application**. For remote devices, HTTPS is required for media capture (localhost is the development exception), plus an explicitly configured same-origin reverse proxy supporting Socket.IO/WebSocket upgrades, SSE without buffering and adequate timeouts. Open only the chosen HTTP(S) port deliberately; media UDP/TCP paths depend on ICE/TURN infrastructure. No ports, services or deploys are configured automatically.

This is a portfolio release with local password sessions and shared rooms, not a production security certification or a private team service. There is no email/password recovery, room-level authorization, group-media infrastructure or guarantee of Internet/NAT connectivity. WebRTC transport encryption does not encrypt SQLite/uploads at rest and is not a claim of independently verified end-to-end security.

## Attribution

Application evolution, visual identity and documentation by **[Federico Santorsola](https://github.com/Frero0)**. Relay Connect builds on the author's Relay implementation; third-party libraries retain their own licenses. See [ATTRIBUTIONS.md](ATTRIBUTIONS.md) and the bundled frontend notices. No blanket license is assigned to inherited or third-party code. No public repository/demo URL is asserted before publication.
