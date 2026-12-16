# SfxChat

SfxChat is free to use. If it saves you time, you can [buy Dorely a coffee](https://buymeacoffee.com/dorely).

A desktop workbench for Windows and Linux for creating, comparing, and organizing sound
effects, music, and single-speaker voice with a chat assistant.
[Public source](https://github.com/Dorely/SfxChat) · [MIT license](LICENSE) ·
[Third-party notices](THIRD_PARTY_NOTICES.md).

## Download

Get the newest build from [Releases](https://github.com/Dorely/SfxChat/releases/latest).
Builds are unsigned and do not update themselves; install a newer release over the old one.
Your library stays in place.

- **Windows x64:** run `SfxChat-Setup-<version>.exe`. SmartScreen may warn about an
  unrecognized app; choose **More info → Run anyway**.
- **Debian/Ubuntu x64:** `sudo apt install ./SfxChat-<version>-amd64.deb`, then open SfxChat
  from the app menu. This also puts the `sfxchat` agent command on PATH.
- **Other Linux x64:** `chmod +x SfxChat-<version>-x86_64.AppImage` and run it. AppImages need
  FUSE 2 (for example the `libfuse2`/`libfuse2t64` package); without it, run the file with
  `--appimage-extract-and-run`. Agent CLI/MCP integration needs the .deb, because an
  AppImage's paths change on every launch.

Linux packages need glibc 2.38 or newer (for example Ubuntu 24.04, Debian 13, or Fedora
39 and later); v0.2.1 also runs on glibc 2.34 (Ubuntu 22.04, Debian 12). Saving API keys or
a Codex login on Linux needs a running Secret Service keyring such as GNOME Keyring or
KWallet; without one, SfxChat reports secure storage as unavailable instead of storing
secrets in plain text.

## Generative Studio in v0.4

Give the assistant a musical idea or a sound cue to develop locally. For example,
“Write an eight-bar question and answer. Keep the first three notes recognizable,
turn the reply upside down and let a second voice play it more softly.” Or try
“Make three versions of a little glass latch. Keep the click on the same frame
and vary the pitch and spacing of the tiny chimes after it.” Local rendering
needs no provider key or generation credits.

- In **Studio → Notes**, open **Pattern generator** to write rhythms and pitch
  sequences, preview voiced chords, strums and ratchets, then place ordinary
  editable notes. Transform a copy to keep the original phrase.
- In **Arrange**, set performance variation for each track. Protect accented
  onsets, lock one layer across takes or link layers so they vary together. The pattern seed writes the
  score. The render seed chooses a performance.
- Design a tone from up to 24 additive partials. Use note curves, oscillators,
  velocity, touch or seeded motion to bend pitch, change timbre, scan grains
  and move sounds in stereo. Repeat smooth automation over any beat cycle.
  New inserts include chorus, phaser, tremolo, ring modulation, bit crushing
  and high-pass and band-pass filters.

Agents can [write a phrase, create a reply and audition a patch](resources/skill/references/generative.md)
with the same local operations. The in-app assistant, CLI and MCP share the
recipe format and [revision workflow](docs/agent-workbench.md#generative-studio).
Use **Settings → Agent integrations** to refresh installed skills after upgrading
and reconnect running MCP clients to pick up the tool schemas.

## Workspace and providers

Chat occupies a resizable left sidebar once a Codex account is connected or a chat model is
added; until then it stays hidden. The chat button at the left of the top bar hides or shows it,
and the choice is remembered on this device. While chat is hidden, the top bar also switches,
creates, renames, and deletes sessions. Effects Library, Music Library, Voice Library, and
project-wide Playground views share the right workspace. Generate sound
effects through ElevenLabs, music through a configured music target, and voice
through ElevenLabs or Gemini,
audition candidates, record feedback, regenerate linked alternatives, and organize
names, descriptions, tags, collections, and review status. WAV/MP3/Ogg Vorbis imports and exports
preserve original bytes; an asset loop point (read from a WAV smpl chunk or Ogg LOOPSTART
tags, or set in the inspector) makes looped playback and WAV export repeat from there. Search includes original prompts, voice transcripts, and feedback. Local library
use needs no provider login.

Work is organized into projects. The project dropdown in the top bar switches between them,
and each project holds its own conversations, shared reviews and Playground, plus its own effects, music, and voice libraries,
while provider configuration and credentials stay app-level. Session titles are editable in
place, and the assistant names each session as the scope of the work becomes clear. The chat
composer holds the model and reasoning-effort picker; the palette button in the top bar switches
between the Studio, Midnight, Ember, and Daylight themes (also under Settings → Appearance), and
the choice is remembered per device.

Agent-created cue sheets open automatically in the Playground without starting
audio. Agents can prepare a draft with `open:false` and open it when ready.

The Playground supports Effects, Music, and Voice modes. Settings has **one API key
per provider**, shared across ElevenLabs effects/music/voice and Gemini music/voice/
direct Gemini chat. Model and default-voice choices are independent of credentials.
Equal legacy keys consolidate automatically; differing saved keys remain encrypted
until you choose which to retain. No capability-specific key fields remain.

Voice defaults to Eleven v4 or Gemini 3.8 Flash TTS. ElevenLabs models are discovered
live with the saved key. **Refresh models** checks current availability. Eleven v4
accepts up to 100,000 characters per request, subject to the live model limit. Reviewed
v4/v3, Multilingual v2, Flash and legacy Turbo profiles supply different prompting
guidance and controls; newly discovered TTS IDs use a conservative plain-text profile.
Realtime-only variants are shown as unavailable. Gemini retains its labeled built-in
Flash/Flash-Lite catalog. Choose an existing voice, discover regional voices,
and set supported delivery controls. Gemini style stays separate from its verbatim
transcript. Originals are MP3 for ElevenLabs and WAV for Gemini. The inspector preserves
script/voice/settings provenance and offers editable regeneration with parent lineage.
Every candidate is a separate purchase; scripts are never split, models never silently
changed, and uncertain generations never retried automatically. See the dated
[voice coverage and controls](docs/knowledge/voice-generation.md) and packaged
[ElevenLabs](resources/skill/references/elevenlabs-voice.md) / [Gemini](resources/skill/references/gemini-voice.md)
guides. Cloning, voice creation, multi-speaker dialogue, and real-time voice chat are
outside this implementation.

ElevenLabs Latest selects Sound Effects v3 and Music v2.5 as of December 2, 2026.
ElevenLabs retires Music v1 on January 31, 2027 and SFX v2 on March 1, 2027.
Choose Latest or a current model for any saved legacy pin before its retirement date.

The chat composer shows a local tiktoken estimate including the draft, instructions,
and tool history against the selected model's default Codex context size (272,000
tokens for the configured models). The meter is advisory; hidden reasoning and
server accounting can differ. See [context counter evidence](docs/research/chat-context.md).

The assistant uses direct Codex OAuth and Responses streaming adapted from the
Lorekeeper and PixelChat references. There is no CLI prerequisite. Source and builds alone do not establish that a particular account can log in or use a model;
see [verification](docs/verification.md) for actual evidence and live acceptance.

The **Studio** adds editable local arrangements: sections, tempo/meter, note and
sample clips, reusable patterns, synth/SoundFont instruments, inserts, sends and
automation. The legacy **MIDI Studio** remains available. UI and MCP share revision-
checked operations, background rendering, history/restore, and package export/import.
Production WAVs use 48 kHz float32 or PCM24, with aligned stems and an explicit
tail/loop policy. Long WAV analysis uses bounded reads. See
[local DSP limitations](docs/research/local-dsp.md) and [verification](docs/verification.md)
for what has actually been exercised; successful rendering is not listening acceptance.
The [local creative trials](docs/workstation-trials.md) cover orchestral, house,
trance and layered game-effect candidates, their revisions and review locations.
They also include a public-domain Mozart score reconstruction, with a plain baseline
and a performance pass for comparing MIDI execution and SoundFont expression.

Remote services, Gemini analysis,
cloud sync, automatic updates, signed installers, and macOS packages are
deferred. Composition plans, audio reference, inpainting, streaming, and stem separation
are available from the providers but not exposed by this app.

## Agent integration

The Windows installer and the Linux .deb include `sfxchat` and `sfxchat mcp`. Agents share the desktop library
and use persistent cue reviews for user audition, selections, feedback,
and export. The desktop starts on demand; disconnecting a client leaves admitted
jobs running. Generation request IDs prevent accidental repeat purchases.

Opening a review displays cue-grouped sound cards in the Playground results area.
Every sound card shows a moving playhead and elapsed/total time. Click or drag the
waveform to seek; Play/Pause keeps the position and Stop returns to the start. With
Loop on, a saved loop plays its intro once and then repeats only the loop; Loop and
preview gain change without interrupting playback.
Candidate notes and selection controls sit under each card, with cue feedback and
manual Loop toggles alongside or below. The Playground header and generation form stay
in place; **All Playground sounds** returns to the project’s shared results.
Selecting a candidate, rejecting all candidates, or marking a cue unreviewed saves
immediately, including any pending review edits. Notes and other edits can also be
saved with **Save review**. Save remaining edits before switching reviews or exporting
selected sounds; failed saves keep the draft available for retry.

```powershell
sfxchat guidance
sfxchat call list_voice_models --json '{"providerId":"elevenlabs","refresh":true}'
sfxchat skill install --scope project --project C:\work\game --target codex --target claude --mcp --dry-run
sfxchat skill install --scope user --target codex --target claude --mcp
```

Settings → Agent integrations provides the same controls. Skills contain the full
app audio-design guidance and check its version against the running app. See the
[CLI/MCP and installation guide](docs/agent-workbench.md) and
[Chimera migration recipe](docs/chimera-integration.md). Actual verification and
remaining platform/provider gaps are recorded in [verification](docs/verification.md).

## Development on Windows x64 and Linux x64

Use Node.js 22.12+ in the 22 line (or Node 24), npm, and Git. Windows also needs Visual
Studio C++ Build Tools with the Windows SDK and CMake; Linux needs a C/C++ toolchain
(`build-essential`), CMake 3.15+, and `xz-utils`. Each platform packages only for itself:
Windows builds the NSIS installer and Linux builds the AppImage and .deb. The agent build
downloads a checksum-pinned Node 24 runtime for distribution; installed users need no Node
installation. See [rebuild details](docs/research/agent-runtime.md).

```powershell
npm ci
npm run dev:browser
npm run typecheck
npm run package
```

For manual UI verification, close any running SfxChat instance, run `npm run dev:browser`,
and open the printed `http://127.0.0.1:<port>` URL in the Codex in-app browser or a
regular browser. Use one tab. This is the real app renderer, library, jobs, and
OS-backed credentials, so edits and paid generations have their normal effects.
Electron owns the privileged operations without creating a desktop window; the
browser receives readiness only and never stores provider keys. The development
host binds only to loopback and refuses requests from other web origins. Import,
export, and directory selection use app dialogs for absolute paths on the host.

This mode builds once; rebuild and reload after code changes. CLI/MCP clients connect
to the same running owner and can open reviews in the browser without autoplay.
Playback is user-controlled; agents have no play/stop tools. Press Ctrl+C in the launching terminal to stop the host. Use `npm run dev`
for desktop-specific checks such as native dialogs and installer integration.

Installation rebuilds SQLite for the pinned Electron runtime. Run `npm run rebuild` after
changing Electron/native dependencies. Unsigned packages are written to `release/`;
local packaging does not publish them.

Releases are built and published locally; the project uses no hosted CI. After the
version bump (`npm version patch --no-git-tag-version`) is committed and pushed, run
`npm run release` on Windows with WSL and a signed-in GitHub CLI (`gh`). It builds the
Windows installer, then the AppImage and .deb inside WSL from the same commit, and creates
release `v<version>` with all three files. It refuses uncommitted or unpushed work and
stops if that version is already published. The WSL distro needs `build-essential`,
`curl`, and `xz-utils`; [release-linux.sh](scripts/release-linux.sh) caches
checksum-pinned Node and CMake under `~/.cache/sfxchat-release` there. Set
`SFXCHAT_WSL_DISTRO` to build in a distro other than the default.
`npm run release -- --no-publish` builds the three packages without publishing.

This project carries no automated tests. Verify changes with `typecheck`, the production
build, and live/manual runs of the app, and record what was actually checked in
[verification](docs/verification.md).

For interactive debugging in VS Code, select `Debug SfxChat` in Run and Debug and
press F5. This launches the development app with source-mapped main-process and
renderer debugging. The app allows one running instance per library: if the installed
app or a CLI-started owner is already running, the development build asks to close it
and takes its place, so the renderer debugger can attach.

## Connect and create

1. Open Settings and connect Codex in the system browser. The temporary callback
   listener uses localhost port 1455; another app's login may occupy that port.
2. Save your ElevenLabs and/or Gemini API key in the provider sections of Settings. Credentials use Windows-backed
   encryption. Settings reads expose readiness, never stored values. An empty key
   removes the saved key.
3. Add a music target (ElevenLabs Music or Gemini Lyria) and choose its model, or
   choose voice defaults. These selections use the shared vendor key. Provider
   access and pricing depend on your account.
4. Request sounds, music, or single-speaker speech in chat or use the Playground form. Generation runs directly
   without a separate spending approval and uses your provider account's credits.
5. Audition candidates, record feedback, and regenerate. Metadata edits preserve
   original prompts, hashes, requests, and files.
6. Export original bytes, PCM WAV, or Ogg Vorbis through the inspector, or export
   selected cues as a pack. Choose a new destination; existing files are refused.

For manual regeneration, edit **Generation prompt** in the inspector to describe
the complete desired sound. It starts with the original prompt; **Feedback** is
kept separately as review notes. Use chat to turn feedback into a revised prompt.
See the API knowledge notes — [sound effects](docs/knowledge/elevenlabs.md),
[ElevenLabs Music](docs/knowledge/elevenlabs-music.md), and
[Gemini Lyria](docs/knowledge/gemini-lyria.md) — for prompting guidance and documented
endpoint limitations.

## Make music

Switch the Playground to **Music**, choose a length, and optionally mark the track
instrumental or target a different configured provider. Music prompts carry the whole
creative direction — genre, instrumentation, tempo, key, structure, and any lyrics — so
a revision is a new generation with a restated direction, not an edit of the previous
track. Lyria and ElevenLabs Music answer length, structure, and vocal questions
differently; the assistant follows the active provider's documented behavior, and each
note above records what was verified and what remains unverified.

## Trim sounds and find loops

Open a sound's inspector and choose **Trim or loop…**. Set the in/out points,
zoom into the selection to refine its edges, optionally add short fades, and click
**Play selection** to hear just that area. The button switches to **Stop selection**
during playback. Changing the selection or fades stops the old preview; the next
play uses the updated area. The **Spectrogram** toggle shows the same rendered
spectrogram view that the assistant can attach in chat. **Save as new asset** creates a WAV in the library and current Playground.
The source is retained, and the new asset records its parent, exact sample-frame
interval, fades, source hash, and decoder. Export the derivative through its inspector.

The editor header shows estimated tempo, key, and integrated loudness; hover a chip
for what it measures. **Bar grid** overlays the estimated bars on the waveform.
Switch to **Loop** and click **Find loop points** to rank whole-bar loops for music,
or texture loops for ambience. Optionally set the shortest and longest length,
require the loop to start at the beginning, or tick **End as late as possible** so
most of the track plays once as an intro. Candidates appear as a list and
as brackets on the waveform. Select one, adjust the seam crossfade if needed (and the
level match, which can ramp across the whole loop or only its last seconds when the
ending winds down), click
**Play seam** to hear the end of the loop wrap into its start, or **Play loop** for
the whole loop once. Then choose **Save loop as new asset**. The assistant and MCP
agents use the same search through `find_loop_points`. Match labels are
measurements to help choose what to audition, not musical judgment.

### Listen together

1. On a sound card open **Compare & discuss**. Add two or three sounds, or use
   one as a reference. **Use selection** in the trim editor hands off a region.
   **Ask about selection** prepares a chat draft so you can check the target and
   the request before sending.
2. Choose **Compare**, set a question and adjust the excerpts. **Blind order**
   hides identities until Reveal. **Match window RMS** attenuates louder windows
   for comparison. **Try in context** repeats each sound at the same trigger
   times over an optional background. Keep the combined preview under 30 seconds.
3. **Prepare comparison** opens a silent Playground review. Play one label, play
   the sequence, or switch between aligned excerpts at the playhead. Use **Full
   sound** to check the original channels. Drag on the label strip or enter
   times to mark a range, save a comment or ask for a change. Search the library
   for words from the note to audition the moment again.
4. **Keep** selects the underlying candidate for export. It does not save a cut
   or change library acceptance. Save a trim as its own asset first to choose a
   particular cut. **Done** can leave cues undecided.

In Studio choose **Try changes** to suspend autosave, change a layer and
**Prepare preview** using the Render & export region. **Discard experiment**
restores the saved arrangement. **Keep as take** commits the edit and stores
the exact stereo render of that region. The quick listening copy is mono.

See the [agent workflow](docs/agent-workbench.md#listening-and-revisions)
for the same operations in CLI and MCP.

The assistant can use `analyze_audio` to examine timestamped amplitude
measurements, detect energy-based event intervals as candidate clip spots,
estimate tempo, key, and loudness, rank loop points with `find_loop_points`, and
probe how a candidate loop's end wraps to its start; `trim_asset` keeps a focused
section or renders a seamless loop with a wrap crossfade. These local operations
need no audio-provider key or paid generation. When the configured chat model
supports image and audio input, the assistant can also attach a spectrogram view
and a bounded listening clip of a library asset — those are observations at the
model's fidelity, never approval. Each attachment stays visible and playable in
the chat history for your own inspection. Give timing hints when the desired event is
ambiguous, and audition every result yourself.

Editing supports MP3 and RIFF PCM/float WAV, up to 64 MiB of source bytes and
192 MiB of decoded float samples. Unsupported WAV encodings remain available for original-file
playback/export. Edits use decoded duration (which can differ from MP3 metadata),
round endpoints to nearest sample frames, and save float32 WAV without another lossy
encode. Zero fades preserve retained decoded samples; optional fades change only
their edge samples. Preview gain does not affect saved audio. Research findings and
source links are recorded under [docs/research](docs/research/agentic-audio-editing.md).

The initial configurable chat model is `gpt-5.6-sol`, following Lorekeeper. ElevenLabs effects,
music and voice default to the newest model each endpoint lists (older models can be
pinned deliberately). SFX uses `mp3_44100_128`, optional 0.5–30 second duration, looping,
and prompt influence. Account availability and output rights are provider-controlled.
In-app chat can send short mono clips, comparison sequences and temporary
mixes to the selected model. Unknown audio capability is marked unverified.
A text-only model can prepare a comparison for you. A successful request
does not establish that the model heard or judged the clip. Changing model or
provider withholds prior audio from the next request. Local chat attachments
remain playable.

## Data and recovery

The per-user profile (`%APPDATA%/SfxChat` on Windows, `~/.config/SfxChat` on Linux) contains `library.sqlite`, `originals/`,
`chat-media/` (the spectrogram images and listening clips the assistant attached in
chat, kept for the transcript), and
encrypted `secrets/`. Do not publish this directory. Uninstalling does not
intentionally delete library data. See verification for the tested installed path. What the app lists is scoped to the active project; switching projects changes the listing, not where files live.

Renderer reloads leave jobs and turns running. Closing the app stops active work.
On restart, undispatched jobs can run, while interrupted dispatched requests become
uncertain and are never automatically replayed. Cancellation may occur after billing.
Invalid returned audio is retained with a failed job. Export checks original hashes.

## Troubleshooting

If startup reports **This library was created by a newer SfxChat version**, install
a build from the current source. Development and installed builds share the same
library, so running newer development code can upgrade it beyond an older installed
build's supported schema. Build with `npm run package`, close SfxChat, and run the
new installer in `release/`. Keep the existing library; do not reset its schema
version or delete it. The displayed app version alone may not distinguish local
builds made from different commits.

Settings → **Open diagnostic logs** opens the profile's `logs` folder. Logs record chat
requests, tool activity, generation outcomes, and errors with conversation/job IDs,
HTTP status, provider error details, and request IDs when supplied. Failed chat
messages include a diagnostic reference that matches the saved record. Logs rotate
at 2 MB with three archives. Credentials are redacted; request bodies, chat text,
tool arguments/results, and audio are not routinely logged. A provider's error
message can quote submitted content, so review diagnostics before sharing them.

If a chat follow-up fails after generation, the completed sound remains available.
Continuing the conversation reuses saved tool outcomes. Older histories affected
by the empty-terminal-output bug restore missing calls from the durable tool ledger
before contacting Codex; the repair does not generate audio again.

## Project references

- [VISION](VISION.md): product intent, not implementation status.
- [Architecture](docs/architecture.md) and [FILEMAP](FILEMAP.md): runtime and navigation.
- [Accepted plan](docs/implementation-plan.md): v0.1 scope.
- [API knowledge](docs/knowledge/README.md) and [sources](docs/sources.md): provenance.
## Review completion

Reviews support **Done**, an **Archived** list, and explicit **Reopen**. Done saves
and locks the review, then returns to the Playground, where the open reviews are
listed; finished ones stay reachable through Archived with playback and export. CLI/MCP expose attributed
completion status, completion-aware waits, and review resource notifications; see
[agent workflow](docs/agent-workbench.md#completing-and-archiving-reviews).
Libraries upgrade to schema v5 and cannot be opened by older builds.

Project and conversation trash buttons open a confirmation before deletion. Deleting a
conversation preserves project audio, reviews and the shared Playground. Deleting a
project removes its workspace records; original media files remain on disk. Active work
must finish first. Existing conversation Playground lists migrate into one shared list.
