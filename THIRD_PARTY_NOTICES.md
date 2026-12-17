# Third-party notices

SfxChat is MIT licensed; see [LICENSE](LICENSE). The vendored ElevenLabs skills retain
their separate [sound-effects MIT license](.agents/skills/elevenlabs-sound-effects/LICENSE)
and [music MIT license](.agents/skills/elevenlabs-music/LICENSE), copyright 2024
ElevenLabs; their files are unchanged.

Dependencies retain their licenses in their installed packages. Electron includes
its Chromium and third-party license notices. No sibling-app binaries, databases,
or credentials are distributed.

`mpg123-decoder` 1.0.3 is used for local MP3-to-PCM decoding. Its JavaScript/WASM
wrapper is MIT licensed; its embedded libmpg123 code is LGPL-2.1. The pinned
attribution, source links, decoder caveats, and packaging details are recorded
in [third-party/mpg123-decoder.NOTICE.txt](third-party/mpg123-decoder.NOTICE.txt)
and [docs/research/audio-decoding.md](docs/research/audio-decoding.md). The
LGPL text and exact wrapper/mpg123 source archives are under
[third-party](third-party/) and ship under `resources/app.asar.unpacked/third-party/`.
The decoder is unpacked separately for replacement with a compatible rebuilt version.

Generated audio is governed by the provider's terms and the user's account.
SfxChat's software license does not assign an MIT license to that audio.

The agent command redistributes Node.js 24.21.0 for Windows x64 and Linux x64 under its upstream
[license bundle](third-party/node-LICENSE.txt). The CLI includes MIT-licensed
Zod. The application dependencies retain its license. Bundled skill guidance
is SfxChat-authored material under the project's MIT license.

The native encoder statically links unmodified libogg 1.3.6 and libvorbis 1.3.7,
copyright Xiph.Org Foundation and contributors, under their preserved
[libogg](third-party/encoding/libogg-LICENSE.txt) and
[libvorbis](third-party/encoding/libvorbis-LICENSE.txt) BSD license notices.
Pinned source archives, hashes and upstream checksum listings are retained under
`third-party/encoding` and shipped with the app. [Build/provenance instructions](docs/research/agent-runtime.md)
describe the helper and runtime; this bookkeeping does not license generated media.

The native helper also statically links unmodified FluidSynth 2.6.1, copyright Peter Hanappe
and others, under the GNU Lesser General Public License 2.1 — its preserved
[license](third-party/synthesis/fluidsynth-LICENSE.txt) — together with Apache-2.0-licensed
[gcem](third-party/synthesis/gcem-LICENSE.txt). Pinned source archives, hashes and the rebuild
recipe are retained under `third-party/synthesis` and shipped with the app; see
[MIDI synthesis provenance](docs/research/midi.md). The bundled General MIDI bank is
[GeneralUser GS v2.0.3](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins,
distributed under its own [license](resources/soundfonts/GeneralUser-GS-LICENSE.txt), which
permits unrestricted use in music creation and in software projects. That license also records
that some contained samples originate from third-party banks of imperfectly documented
provenance. The bank and engine are runtime resources, not SfxChat-authored material, and this
bookkeeping does not license generated audio.

The local arrangement engine uses BSD-3-Clause `js-synthesizer` 1.13.0 and its
LGPL-2.1 FluidSynth 2.4.6 Emscripten build. The plain engine excludes libsndfile.
Licenses, corresponding source archives, hashes and replacement/rebuild directions
are in [third-party/wasm-synthesis](third-party/wasm-synthesis/README.md) and ship
with the app. The browser engine and Node dependency remain separate replaceable
files. GeneralUser's license and sample-provenance caveat above apply to this path.

## FFmpeg 9.1

SfxChat uses a separately executable build of [FFmpeg](https://ffmpeg.org/),
copyright the FFmpeg developers, under the GNU Lesser General Public License
version 2.1 or later. See the unmodified [license](third-party/ffmpeg/COPYING.txt),
[upstream licensing notes](third-party/ffmpeg/LICENSE.txt) and
[MinGW-w64 notice](third-party/ffmpeg/mingw-NOTICE.txt). FFmpeg comes without
warranty. The application does not link FFmpeg libraries into its own process.
The closed set of formats and filters is configured with autodetection and
networking disabled. No GPL or nonfree build options are enabled.

The corresponding [source archive](third-party/ffmpeg/ffmpeg-9.1.tar.xz),
[signature](third-party/ffmpeg/ffmpeg-9.1.tar.xz.asc), notices and
[build script](third-party/ffmpeg/rebuild.sh) ship unpacked under
`resources/app.asar.unpacked/third-party/ffmpeg`. Extract the archive and in
a fresh build directory run `sh /path/to/rebuild.sh /path/to/ffmpeg-9.1 linux`
or substitute `windows` for the MinGW cross build. The distributed binaries
were built on Ubuntu 24.04 x64 with GCC and MinGW-w64 GCC 13 POSIX.
Copy your executable in place of `resources/agent/sfxchat-media`
(with the executable suffix on Windows). For development builds replace
the appropriate binary under `third-party/ffmpeg` and update the checksums
in `scripts/build-agent.mjs`. Source and DLL provenance is recorded in
[the source notes](docs/sources.md).
