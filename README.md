# SfxChat

SfxChat is free to use. If it saves you time, you can [buy Dorely a coffee](https://buymeacoffee.com/dorely).

A desktop workbench for Windows and Linux for creating, comparing, and organizing sound
effects, music, and single-speaker voice by hand or with external agents.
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
  `--appimage-extract-and-run`. Agent CLI integration needs the .deb, because an
  AppImage's paths change on every launch.

Linux packages need glibc 2.38 or newer (for example Ubuntu 24.04, Debian 13, or Fedora
39 and later); v0.2.1 also runs on glibc 2.34 (Ubuntu 22.04, Debian 12). Saving provider API keys
on Linux needs a running Secret Service keyring such as GNOME Keyring or
KWallet; without one, SfxChat reports secure storage as unavailable instead of storing
secrets in plain text.

## Hand a sound between the editor and an agent

Ask an external agent to open a saved revision, a particular design layer
or a passage of a recording. The Workshop can show the same selection
back to the agent, including exact frame boundaries. Playback stays under
your control. See the [handoff examples](resources/skill/references/workshop.md#share-an-edit-with-the-user).

You can leave an editor, check another tab and come back to your draft.
When an incoming request would overwrite an edit, choose **Keep draft** or
**Replace draft**. These drafts live in memory. Save changes before
switching projects yourself, reloading or quitting.

## Take an editable sound to another project

In **Workshop → Recipes**, choose a saved design, family, sample, pool,
processing chain, audition scenario, delivery profile or library sounds.
**List dependencies** shows the revisions and media that travel with them.
The export includes full source files, original containers, notes and
prompts. Check privacy, credits and usage permissions before sharing it.

To load a trusted recipe, choose its unpacked folder containing
`recipe.json`. Use **Inspect and verify**, then **Import recipe**.
Use **Jobs** to open the imported items in their editors. Each included
revision gets its own editable copy. Imported sounds start unreviewed.
[CLI workflow](resources/skill/references/workshop.md#move-an-editable-recipe)

## Export a set of sounds

In Playground, enable **Keep multiple variations in selection order** on
a cue before picking. Each kept sound gets a number. A single-choice cue
still works alongside it.

Open **Workshop → Delivery** and choose sounds, a saved review or a
completed batch. Start with an export profile, preview filenames and
choose a new folder. Export individual files, a gap-separated audio
sprite with frame offsets, or both. Options include 16/24/32-bit PCM and
float WAV, 16/24-bit FLAC, Ogg Vorbis, AAC in M4A and exact library copies.
WAV can embed named markers. WAV and Vorbis conversions carry saved loops.

Use **Verify or reuse an earlier pack** to check the files against
the manifest and the local job receipt. The manifest may include notes,
prompts, source links and credits. Review it before sharing.

## Produce a set of variations

Choose a saved design in **Workshop → Families**. Add controls to vary,
plan the takes and preview individual slots. Save the family to render all
or part of the set. Increase Generation for fresh random choices. Lock a
layer's seed to keep its randomness consistent.

In **Audition**, load the render job or a collection. Check for level
differences, seams, silence, mono cancellation and likely duplicates. Try
a walk, burst, acceleration, scatter, regular cycle, transition or explicit
sequence with a voice limit and optional background. Save the scenario or
render the mix as a new sound. Create a review to collect listener decisions.
The [workshop guide](resources/skill/references/workshop.md) describes the CLI.

## Generate procedural sound

Under **Workshop → Design**, try **Tin marble**, **Gravel**, **Cable**,
**Drive**, **Marsh**, **Pulse** or **Ice**. Change a layer's material, pitch
or excitation. In **Events** choose a gesture and plan contacts before
rendering. **Modulators** lets you drive settings with curves, steps, LFOs,
random walks and technical measurements from other recordings. Each design
runs locally and can combine recorded and synthesized sound.

## Build a layered sound

Open **Workshop → Design** and choose a starter. Click a layer to change its
sound source, position, pitch or processing. Use timing markers to place an
attack against a cue and a group to process related parts together. A macro
can change several settings at once. Try a performance, prepare a preview,
then save a design and render the mix or stems. The timeline shows actual
event positions after rendering. Reopen an output to revisit its exact take.

## Process library sounds

Choose **Workshop → Process** and pick an original recording or sample. Load
a starter chain or add processors. Click a step to edit it. Use **Compare A/B**
to prepare a short before-and-after file, then play it once. Matching levels
only affects the preview. Save presets with history, add sources for a batch
or render the chain directly. Select a processed output and choose **Reopen
original and chain** to work on it again. See the
[CLI guide](resources/skill/references/workshop.md) for processor discovery.

The 50 processors include click and hum repair, noise profiles with a
residue preview, time and frequency masks, cross-synthesis, granular clouds,
Doppler motion and reverb from an impulse response. Try **Wind through glass**
on a rustle or **Close pass** on a motor sound. For granular synthesis that
follows another sound, choose a granular source in Design and add modulation.

## Explore and sample

In **Workshop → Samples**, pick a source and choose **Find moments**. Sort
by attacks, level, brightness, tonal character or acoustic similarity. Narrow
the search to a waveform selection and decrease the window size for more detail.
**Prepare reel** makes a short listening copy. Click a numbered excerpt to
select the matching source frames. Only a playback button starts audio.

Use **Slice** to suggest cuts from onsets, gaps, timestamps, recording markers,
beats, bars or equal divisions. **Edit** stores exact source frames, edges,
loop, root pitch, channel, reversal and notes as a revision. Consolidate a
saved sample when you need an independent WAV. **Workshop → Pools** combines
revisions with weights and velocity ranges, builds a Studio instrument, or
publishes a named audio pack to the local vault for other projects.
Publishing copies audio and its source history. Deleting the source project
leaves those shared copies available.

## Record and import in the Workshop

Open **Workshop → Record** and create a brief, or have an external agent
send one with `recording_request`. Choose the microphone, channel count,
rate and pre-roll. **Enable microphone** arms the input. Use **Record now**
or choose a threshold trigger before arming. Pause, mark events and stop.
Preview a take, keep it as a float WAV or discard it. Only kept takes enter
the library. **Finish brief** returns your notes and signals the agent.
Input processing is device-dependent. A raw request asks for echo cancellation,
noise suppression and automatic gain to be off. The saved metadata includes
the settings reported by the browser. The app never monitors the mic to speakers.

**Workshop → Import** accepts absolute files, folders and direct public
HTTPS media links. Supply media you can use and record its source and usage.
For YouTube and similar sites, provide an authorized local copy or direct
media file. The importer does not browse watch pages or use account cookies.
Choose an audio track by its zero-based index and optionally mix down to mono
or stereo. WAV, MP3, Vorbis, FLAC, AIFF, AAC, M4A, Opus, MP4, MOV, WebM,
MKV and MIDI are supported subject to codec and channel layout. Allow space
for both the source (up to 8 GiB) and any decoded WAV (under 4 GiB).
See **Jobs** for cancellation and per-item errors. Inspect the asset to edit
attribution or export its exact original container. The bundled local decoder
requires no separate FFmpeg install. See the [workshop guide](resources/skill/references/workshop.md).

## Generative Studio in v0.4

Give your agent a musical idea or a sound cue to develop locally. For example,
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
with the same local operations. The UI and CLI share the
recipe format and [revision workflow](docs/agent-workbench.md#generative-studio).
Use **Settings → Agent integrations** to refresh installed skills after upgrading.

## Workspace and providers

SfxChat uses external agents through the CLI. The desktop has no chat login
or server registration. The top bar switches, creates, renames, and deletes optional
sessions for organizing jobs. Effects Library, Music Library, Voice Library, and
project-wide Playground views share the right workspace. Generate sound
effects through ElevenLabs, music through a configured music target, and voice
through ElevenLabs or Gemini,
audition candidates, record feedback, regenerate linked alternatives, and organize
names, descriptions, tags, collections, and review status. WAV/MP3/Ogg Vorbis imports and exports
preserve original bytes; an asset loop point (read from a WAV smpl chunk or Ogg LOOPSTART
tags, or set in the inspector) makes looped playback and WAV export repeat from there. Search includes original prompts, voice transcripts, and feedback. Local library
use needs no provider login.

Work is organized into projects. The project dropdown in the top bar switches between them,
and each project holds its own sessions, shared reviews and Playground, plus its own effects, music, and voice libraries,
while provider configuration and credentials stay app-level. The palette button in the top bar switches
between the Studio, Midnight, Ember, and Daylight themes (also under Settings → Appearance), and
the choice is remembered per device.

Agent-created cue sheets open automatically in the Playground without starting
audio. Agents can prepare a draft with `open:false` and open it when ready.

The Playground supports Effects, Music, and Voice modes. Settings has **one API key
per provider**, shared across ElevenLabs effects/music/voice and Gemini music/voice. Model and default-voice choices are independent of credentials.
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

The **Studio** adds editable local arrangements: sections, tempo/meter, note and
sample clips, reusable patterns, synth/SoundFont instruments, inserts, sends and
automation. The legacy **MIDI Studio** remains available. UI and CLI share revision-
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

**Upgrading from 0.4 or earlier** — remove any old SfxChat MCP entry from
your agent's settings and refresh the CLI skill. The installer leaves your
agent's configuration alone. Old transcripts, chat attachments and encrypted
login data remain on disk. The app no longer displays those conversations
or uses the chat login. Earlier versions cannot open a v7 library.


The Windows installer and the Linux .deb include the `sfxchat` CLI. Agents share the desktop library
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
sfxchat tools audio_listen
sfxchat call audio_listen --input region.json --media-out excerpt.wav
sfxchat guidance
sfxchat call list_voice_models --json '{"providerId":"elevenlabs","refresh":true}'
sfxchat skill install --scope project --project C:\work\game --target codex --target claude --dry-run
sfxchat skill install --scope user --target codex --target claude
```

Settings → Agent integrations provides the same controls. Skills contain the full
app audio-design guidance and check its version against the running app. See the
[CLI and installation guide](docs/agent-workbench.md) and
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

This mode builds once; rebuild and reload after code changes. CLI clients connect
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

1. Create or select a project. Local editing and synthesis work offline.
2. Save your ElevenLabs and/or Gemini API key in the provider sections of Settings. Credentials use OS-backed
   encryption. Settings reads expose readiness, never stored values. An empty key
   removes the saved key.
3. Add a music target (ElevenLabs Music or Gemini Lyria) and choose its model, or
   choose voice defaults. These selections use the shared vendor key. Provider
   access and pricing depend on your account.
4. Request sounds, music, or single-speaker speech through your agent or use the Playground form. Generation runs directly
   without a separate spending approval and uses your provider account's credits.
5. Audition candidates, record feedback, and regenerate. Metadata edits preserve
   original prompts, hashes, requests, and files.
6. Export original bytes, PCM WAV, or Ogg Vorbis through the inspector, or export
   selected cues as a pack. Choose a new destination; existing files are refused.

For manual regeneration, edit **Generation prompt** in the inspector to describe
the complete desired sound. It starts with the original prompt; **Feedback** is
kept separately as review notes. Use these notes to guide the next revision.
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
differently; your agent follows the active provider's documented behavior, and each
note above records what was verified and what remains unverified.

## Trim sounds and find loops

Open a sound's inspector and choose **Trim or loop…**. Set the in/out points,
zoom into the selection to refine its edges, optionally add short fades, and click
**Play selection** to hear just that area. The button switches to **Stop selection**
during playback. Changing the selection or fades stops the old preview; the next
play uses the updated area. The **Spectrogram** toggle shows the same rendered
spectrogram view that an agent can request through the CLI. **Save as new asset** creates a WAV in the library and current Playground.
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
the whole loop once. Then choose **Save loop as new asset**. External
agents use the same search through `find_loop_points`. Match labels are
measurements to help choose what to audition, not musical judgment.

### Listen together

1. On a sound card open **Compare & annotate**. Add two or three sounds, or use
   one as a reference. **Use selection** in the trim editor hands off a region.
   An agent can read the tray through `workspace_selection`.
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
for the same operations through the CLI.

Your agent can use `analyze_audio` to examine timestamped amplitude
measurements, detect energy-based event intervals as candidate clip spots,
estimate tempo, key, and loudness, rank loop points with `find_loop_points`, and
probe how a candidate loop's end wraps to its start; `trim_asset` keeps a focused
section or renders a seamless loop with a wrap crossfade. These local operations
need no audio-provider key or paid generation.
Use `--media-out` to give a compatible external agent a listening copy or
spectrogram. The agent's host determines its ability to hear the result.
A text-only agent can prepare a comparison for you to audition.

The editor streams WAV ranges, including from long decoded soundtracks.
Choose a range up to 64 MiB decoded for WAV trimming and spectrograms.
Whole-file operations support 64 MiB encoded and 192 MiB of decoded float samples. Edits use decoded duration (which can differ from MP3 metadata),
round endpoints to nearest sample frames, and save float32 WAV without another lossy
encode. Zero fades preserve retained decoded samples; optional fades change only
their edge samples. Preview gain does not affect saved audio. Research findings and
source links are recorded under [docs/research](docs/research/agentic-audio-editing.md).

ElevenLabs effects,
music and voice default to the newest model each endpoint lists (older models can be
pinned deliberately). SFX uses `mp3_44100_128`, optional 0.5–30 second duration, looping,
and prompt influence. Account availability and output rights are provider-controlled.
## Data and recovery

The per-user profile (`%APPDATA%/SfxChat` on Windows, `~/.config/SfxChat` on Linux) contains `library.sqlite`, `originals/`,
and encrypted `secrets/`. Do not publish this directory. Uninstalling does not
intentionally delete library data. See verification for the tested installed path. What the app lists is scoped to the active project; switching projects changes the listing, not where files live.

Renderer reloads leave jobs running. Closing the app stops active work.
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

Settings → **Open diagnostic logs** opens the profile's `logs` folder. Logs record
generation outcomes, errors, provider status and request IDs when supplied.
Match a diagnostic reference to the saved record. Logs rotate
at 2 MB with three archives. Credentials are redacted; request bodies, chat text,
tool arguments/results, and audio are not routinely logged. A provider's error
message can quote submitted content, so review diagnostics before sharing them.

## Project references

- [VISION](VISION.md): product intent, not implementation status.
- [Architecture](docs/architecture.md) and [FILEMAP](FILEMAP.md): runtime and navigation.
- [Accepted plan](docs/implementation-plan.md): v0.1 scope.
- [API knowledge](docs/knowledge/README.md) and [sources](docs/sources.md): provenance.
## Review completion

Reviews support **Done**, an **Archived** list, and explicit **Reopen**. Done saves
and locks the review, then returns to the Playground, where the open reviews are
listed; finished ones stay reachable through Archived with playback and export. CLI operations expose attributed
completion status, completion-aware waits, and review resource notifications; see
[agent workflow](docs/agent-workbench.md#completing-and-archiving-reviews).
Libraries upgrade to schema v5 and cannot be opened by older builds.

Project and conversation trash buttons open a confirmation before deletion. Deleting a
conversation preserves project audio, reviews and the shared Playground. Deleting a
project removes its workspace records; original media files remain on disk. Active work
must finish first. Existing conversation Playground lists migrate into one shared list.
