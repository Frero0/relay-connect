# Attribution and licensing notes

Relay Connect's application evolution, interface and documentation are by [Federico Santorsola](https://github.com/Frero0). Relevant source/configuration and fictional seed artwork were adapted from the author's Relay project. Its Git history, installed dependencies, databases, uploads, screenshots and verification reports were not copied as this project's results.

No repository-level license or mandatory copyright notice was found in the supplied video-chat application. No blanket license is assigned to inherited or third-party code. The reviewed starting source is preserved in the initial local commit; obsolete components/configuration are removed from the current application.

The frontend uses React/React DOM (MIT, Facebook, Inc. and its affiliates), Lucide React (ISC with inherited Feather notices), Socket.IO Client (MIT) and their dependencies. Their full browser-distribution notices are included in `public/THIRD_PARTY_NOTICES.txt` and copied into the build. Regenerate with `npm run licenses:generate` after dependency updates.

The backend imports Socket.IO (MIT) and Sharp (Apache-2.0) from npm packages. Sharp's installed native dependencies include libvips (LGPL-3.0-or-later) and codecs under their respective terms. No native binaries are redistributed in this repository; preserve upstream licenses/source information when distributing an installed server. Authoritative notices include `node_modules/sharp/LICENSE`, Socket.IO's license and `node_modules/@img/sharp-libvips-*/README.md`. See [Sharp licensing](https://sharp.pixelplumbing.com/about/#licensing) and [libvips sources](https://github.com/libvips/libvips).

Node.js/SQLite and development tools retain their own licenses. The lockfile records exact dependency versions. Code-native seed artwork, brand assets and fictional accounts/messages are used; there are no third-party photographs, remote fonts or personal conversation datasets. The synthetic media/screens in test screenshots are generated only by the isolated browser harness.
