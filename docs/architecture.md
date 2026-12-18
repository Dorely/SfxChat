# SfxChat architecture

## Runtime and ownership

SfxChat uses Electron, React/TypeScript, electron-vite, and electron-builder with a
Windows x64 NSIS target and Linux x64 AppImage and .deb targets. Exact versions live in
the lockfile. This document describes implementation; [verification](verification.md)
records actual checks. [VISION](../VISION.md) remains product intent.

## Distribution

Each platform packages only for itself: `npm run package` builds the native helper,
pinned runtime, and the current platform's targets in `release/`. The profile is
Electron's `appData`/SfxChat (`%APPDATA%` on Windows, `$XDG_CONFIG_HOME` or `~/.config`
on Linux); `src/shared/platform.ts` gives the CLI the same location and executable
names. On Linux the desktop executable is `SfxChat`; the .deb installs it under
`/opt/SfxChat`, links `/usr/bin/sfxchat` to the agent CLI as the Windows installer adds
the agent directory to the user PATH, and keeps electron-builder's Chromium sandbox and
AppArmor handling. An AppImage mounts at a new temporary path on each launch, so agent
integration installation refuses there and points users to the .deb. The Linux helper
statically links the C++ runtime and builds FluidSynth without OpenMP, so it needs only
glibc. The build distro's glibc sets that floor: v0.2.1 was built on Ubuntu 22.04 and
needs glibc 2.34, while the default Ubuntu 24.04 WSL release distro raises it to 2.38
(C23 `strtoul`, `arc4random`, and the static unwinder's `_dl_find_object`). Releasing
from an Ubuntu 22.04 distro through `SFXCHAT_WSL_DISTRO` keeps 2.34.

Releases are built locally; the project uses no hosted CI. `npm run release`
([release.mjs](../scripts/release.mjs)) requires a clean HEAD pushed to its upstream and
an unpublished `v<version>`. It builds the installer on the Windows host and the Linux
packages in WSL from a `git archive` of that commit
([release-linux.sh](../scripts/release-linux.sh), with checksum-pinned Node 24.21.0 and
CMake 3.31.6 cached in the distro), then publishes the three files with
`gh release create`. Packages are unsigned and there is no auto-update; a published
version is never rebuilt or replaced.

The main process owns persistence, media, providers, credentials, jobs, and external requests.
React owns presentation, selection, forms, and audition controls. The sandboxed,
isolated preload exposes fixed typed operations. Every IPC call validates arguments
and verifies the requesting main frame. The renderer has no Node integration or
general filesystem/shell tool. The shared operation registry owns external schemas/descriptions and delegates to
`WorkbenchService`, `Store`, media, review playback and export owners. UI and CLI adapters use these owners too; provider transports remain behind service ports.

`npm run dev:browser` runs the built renderer over a loopback development host,
while the same Electron main process owns the real profile, secure storage,
providers, background jobs, and local agent bridge. It creates no desktop
window. A shared fixed API factory binds either validated IPC or JSON HTTP calls;
browser responses restore bounded audio byte arrays, SSE delivers changes and
acknowledged UI commands, and the existing scoped media handler serves originals.
The UI identifies browser mode explicitly. Native file pickers become host-path
dialogs that call the same import/export operations. There are no mock services,
fixtures, separate test libraries, or browser credential stores.

The host is unavailable in packaged builds. It binds a random port on `127.0.0.1`,
checks the exact Host header, requires the exact Origin and JSON POST for privileged
calls and shutdown, and requires same-origin fetch metadata for SSE/media. It grants
no CORS access, denies framing, limits RPC input to 2 MiB, and restricts static files
to the built renderer. It is a local development transport, not a remote service.
Use one browser tab because active project and playback state belong to one owning
UI. Closing the last event stream clears UI readiness and playback reports; Ctrl+C
requests normal app shutdown so jobs follow the existing shutdown/recovery rules.
Source changes require rebuilding and reloading; this mode does not provide HMR.
A lost event stream stops playback and displays a disconnected-host notice.

The full-width workspace shows a project and optional job session. The CLI can
read the renderer’s scoped asset, view, review and comparison tray via
`workspace_selection`. A cursor changes when the selection changes. Reporting
is debounced and unavailable after disconnect. Only a user can start playback.

`workshop_open` validates the requested project and resolves one destination
to a page, immutable document pin or exact decoded range. A design can also
specify a named part. The main process issues a correlation ID. The renderer
checks for unsaved edits before changing projects, then acknowledges navigation.
It loads the pinned revision through `workshop_get`, ignores superseded reads
and reports the actual editor focus and pending status. CLI selection exposes
only metadata. A user can keep a draft and cancel the pending request or
explicitly replace the draft. Recipe import shortcuts use the same path.

Visited editors stay mounted within the current project, with document list
subscriptions paused when hidden. Recording is mounted only when visible
and still blocks leaving during capture. Drafts, including pending JSON
edits, are transient. They are not restored after a manual project switch,
reload or exit. Background operations have no need to switch the visible
workspace.

## Procedural gestures and voices

An optional layer event pattern replaces its simple repeat. The planner
schedules a bounded gesture in milliseconds, optionally tied to BPM, then
applies independent probability and variation and draws from the pool.
An event group derives its schedule seed from the design seed and group ID.
Explicit sequences specify velocity, gain, pan and pitch separately. A bounce
uses height, gravity and restitution to space progressively weaker contacts.
These schedules describe a sound gesture. They do not simulate a rigid body.

Voice sources also include noise processes, pulse-width and sync oscillators,
additive partials, a forward-routed FM network, wavetable scans, a motor,
a bank of decaying modes and fractional-delay string and pipe models.
Excitation can come from a source region. Pinned modulation references feed
a control envelope, a threshold trigger or a pitch estimate. Modulator stages
can read earlier stages. Curves are sampled at about 1 kHz, capped at 120,000
values per stage, then interpolated. Rate controls cap below control Nyquist.
Pitch and speed lanes control transport, affecting duration. Keep renders
short for detailed motion. Rich spectra and hard sync can alias. Inspection
reports scheduling and levels. Semantic judgments stay with listeners.

## Layered sound design

The v9 document store also holds effect designs. Saving pins nested designs,
sources, sample pools and processing presets. A prospective edit addresses
own fields and list members by ID or index. Validate the resulting document
as a whole and require its previous revision. Macro mappings apply in order
before validation of the performed parameters. A distinct performance stores
macro overrides, seed, solo, mute and bypass. Stable part IDs derive independent
random streams. Explicit layer seeds hold a part constant across takes.

Planning resolves the actual pool draws and child designs before loading
audio. Expansion caps nesting at eight, layers at 1,024 and events at 4,096.
The worker generates or reads each voice, applies offset and speed, fits
duration, fades and processes the voice, then applies automation and fader.
Start, peak, attack, end, sync and named markers locate the event on the
project sample clock. Pre-roll comes from leadMs. Material before frame zero
is cropped. A fixed duration pads or truncates. In automatic mode the longest
audible route determines the length plus tailMs. Markers follow design time.
Effects that rearrange time can change the audible correspondence to markers.

Layers feed the mix directly or through one group. Sends tap before or after
the fader to parallel returns. Only the mix passes the master strip. Stems
remain stereo, padded or cropped to the mix length before master processing.
An asset records the pinned design, seed, macro controls, performance switches,
part, source hashes, sync frame and markers. Freezing renders a post-fader
layer to an aligned stem and stores a new revision with that sample replacing
the original layer. Pre-fader sends must be converted first. Restore from
history to recover the earlier editable source.

## Sound families and listening scenarios

A family pins a design revision and defines a bounded grid. Count is the
number of takes per grid cell. One-based slot, seed and generation derive
the take seed. Axis path or link identifies a private random stream. Changing
a selection leaves unselected draws unchanged. A sweep traverses the count
within a cell. Linked grid axes share a coordinate. Up to 128 takes can be
planned. Base controls and macro values apply first, then ordered numeric
adjustments. Seed locks preserve the original random stream of a layer and
its grouped gesture. Explicit changes to that layer's parameters still apply.
Each mix or stem stores both its family coordinates and exact performance.
Rendering one slot goes through the ordinary Design worker and library writer.

Technical checks use the same level and source measurements as the editor.
They also evaluate leading and trailing silence, peaks, DC, stereo fold-down,
loop edges and the distribution of loudness across a set. Duplicate detection
compares file hashes. The similarity heuristic compares duration, 64-bin
energy contours and sampled spectra. Neither metric authorizes a decision.

Scenarios run a bounded 48 kHz stereo simulation of up to 512 triggers in
30 seconds. Cycle, shuffle and random rotation are independent of timing
and per-voice variation. Transitions sustain each sound using a saved loop
or the whole source. At the voice limit, skip drops the incoming trigger,
oldest retires the earliest active voice, and quietest compares instantaneous
levels. The timeline records actual starts and ends, truncated events and
steals. The background is mixed separately from the voice limit. Foreground
minus background is a level difference only. A saved mix preserves the
settings, hashes and timeline. A preview attenuates overload for listening.

## Restoration and spatial sound

Process steps and Design chains share one processor catalog. Spectral editing
uses a centered, quarter-hop Hann transform with overlap-add. A profile
estimates the noise floor of each bin. Residue inverts the reduction mask.
Frequency and time boxes can apply gain, isolate, erase or interpolate nearby
magnitudes. Harmonic and percussive masks use median filters in time and
frequency. Separation is approximate. No model classifies the source.
The same granular engine serves as a processor and a modulated design voice.

Motion projects source emissions onto separate ear arrival times with
attenuation, delay, air filtering and panning. The room model adds six
first reflections. An eight-line feedback network provides synthetic
reverb. Imported impulses use partitioned convolution per channel with
a four-million-frame limit and a separate work bound. Reverse reverb and
reverse delay align the dry source at the end of the buffer.

Process and Design preview WAVs use 24 kHz PCM16, mono by default on the
CLI and stereo in Workshop. The original half of an A/B comparison owns
its samples before the input is transferred to the worker.

## Offline processing

The CLI can request one operation schema from the bridge. Reused input shapes
use local JSON Schema references. Workshop and CLI pass the same validated
steps to the main process. A chain is either inline or a versioned project
document. Saving and queueing pin referenced samples. The main process checks
originals and loads only the required ranges. It transfers channel buffers to
a bundled Node worker. One local queue serializes high-memory previews and
renders. Cancelling terminates the active worker. Completed files stay registered.
The ceiling is 48 million combined input channel samples and 48 million per
intermediate sound. Each worker has a ten-minute time limit.

Processing owns a copy of the input. Sidechains are immutable and converted
to the current sample rate. Dry/wet blending pads shorter paths with zero.
Pitch and warp use a quarter-hop Hann phase vocoder with nearby bins locked
to peaks. Formant preservation uses an approximate smoothed spectral envelope.
Integrated loudness uses the music analyzer's gated K-weighted calculation.
Short or fully gated material reports null integrated LUFS and uses ungated
K-weighted energy for matching. The limiter and loudness ceiling use sample
peaks. Output WAVs retain float samples above full scale and report a warning.
The asset stores its parent and exact source range or pinned sample, referenced
hashes, ordered steps, seed and optional preset revision. Preview gain stays
separate. Edits that affect timing do not inherit old loop metadata.

## Sampling and document revisions

Schema v9 adds project workshop documents, immutable history, disposable
technical maps and a shared vault. Document writes compare the current
revision before appending. Restoring and archiving also append. Pools pin
sample IDs and revisions, and pool cursors take an explicit seed. Whole assets
are immutable audio references. Source documents use absolute half-open frame
intervals. Snapping and padding resolve once. Consolidation copies samples
into a float WAV with the source record and retains its parent asset.
Studio instruments receive independent assets and an optional sustain
subrange for pitched looping. Audio clips retain their own play range.

A scan measures all frames for level, crest, stereo and 5 ms energy changes.
It estimates spectrum on up to ten Hann-windowed 1024-point transforms per
window and pitch by normalized lag correlation. Results are technical cues.
The last twelve maps per project are cached by hash, interval and requested
resolution. The maximum of 16,384 windows can widen the effective step.
A reel contains up to 30 s of 24 kHz mono audio with click-reduction edges,
source and reel frames and an optional explicitly reported peak gain.
Reels and temporary previews create no asset and start no playback.

The vault is an explicit cross-project boundary. A pack owns its own WAV
files and source snapshots, including attribution and provenance. Import
checks the copied hash and registers fresh assets in the destination project.
A source project's lifetime does not constrain the shared copy.

## Recording, ingestion and local jobs

Schema v8 adds project-owned recording requests and workshop jobs. A request
UUID and digest recover a submitted job. Each completed output ID is recorded
as work progresses. Local work runs serially, observes cancellation and becomes
interrupted on restart. Shutdown aborts queued work. Project deletion checks
running edits and jobs first. Capture reservations also guard navigation.

The renderer must reserve a pending recording brief before opening a microphone.
The Electron media grant is scoped to a short user-interface request from the
main frame for audio only. Browser development uses browser permissions.
Agent operations can navigate and exchange briefs and revisions. Only the
fixed renderer IPC accepts ordered blocks of interleaved float32 samples.
A silent AudioWorklet captures the input. Pre-roll stays in renderer memory,
active samples stream to a private partial file, and the main process verifies
levels, order and size. Preview reads a bounded window. Keep writes the WAV
header and registers both the asset and a new brief revision. Disconnect and
discard remove pending captures. On restart abandoned partial takes are removed.
Limits are two hours and 4.2 GB per take, whichever comes first.

Imports stage private copies before registration. Directory traversal skips
symlinks and caps the batch at 1000 files. Download uses HTTPS on port 443,
pins a public IPv4 address per hop, limits redirects, and sends no credentials.
Stored URLs omit queries and fragments. File size is bounded to 8 GiB.
The bundled FFmpeg 9.1 process accepts a staged local input and a generated
output path. SfxChat chooses its arguments, stream and format. Compatible WAV,
MIDI and small MP3/Vorbis files stay native. Other media retain the exact
container at `originals/<id>.source` and a separately hashed float32 WAV.
Choose downmix when the native speaker layout cannot be decoded. The original
and playable export paths both stream and verify SHA-256. Attribution edits
retain prior values and are independent of audio bytes. Usage is user-supplied.

## Persistence and originals

SQLite uses WAL, foreign keys, transactional migrations, and FTS5 search. Schema v7 keeps production sessions in the existing conversations table so
job, review and external request IDs survive the upgrade. Fresh libraries
omit chat messages, turns and tool ledgers. Upgrades leave those legacy
records and files in place. Explicit session or project deletion also
cleans up linked database records. Older builds reject this version.

Schema v2 adds projects: every conversation and asset carries a project_id column, and one
setting (project-active) names the active project. A library written before projects is
migrated in one transaction into a single Default project. project_id deliberately carries no
REFERENCES clause, because SQLite cannot add a NOT NULL foreign key to an existing table when
foreign keys are enabled. Project deletion explicitly removes dependent records transactionally. The snapshot the renderer
receives is the active project's slice, and every asset lookup carries an explicit project
scope - the conversation's project when the call has one, otherwise the active project - so
an id from another project fails exactly like a missing one, including on the empty-query
search path. Provider configuration, credentials, and the flat originals/<asset-id> store
stay app-level and shared across projects.
Search covers names, descriptions, tags, collections, prompts, reviews, and feedback.

Assets and jobs carry `kind` (`effect`, `music`, or `voice`). Records written before music
existed have no field and are read as sound effects; no migration was required. All three
kinds share the immutable `originals/<asset-id>.<format>` store: kind is metadata, so
integrity checks, trimming, export, and the media protocol keep one code path. Music tracks and voice
clips also retain `providerPrompt` when the app appended provider-specific guidance to
the submitted text, and `lyrics` when the provider returned lyrics or structure text.

Original files live at `originals/<asset-id>.<format>`. Unique temporary writes are
renamed before database registration. Provenance includes SHA-256, bytes, probed
duration, exact prompt/settings, request ID/usage when returned, and revision parent.
Invalid returned audio remains preserved but fails its job. A crash between file
write and database commit can leave an unreferenced original; startup does not delete
it or regenerate. Staged imports are probed before registration. Ogg Vorbis
originals decode through the bundled helper (`decode`, libvorbisfile, to 32-bit float
WAV within the editing bounds), so they edit, analyze and convert like other audio.
For native sources up to 64 MiB, import reads a file's own loop (the first WAV `smpl` loop, or Ogg `LOOPSTART` with
`LOOPLENGTH`/`LOOPEND` sample tags) into the asset's `loopPoint`. An import entry may
carry a name, tags and description; otherwise the asset takes the file's title tag, then
its filename. When a generation's returned length misses its requested length (effect
`duration`, music `durationMs`) by more than 0.5 s, the asset records `lengthCheck` and
the completed job a `note`. Export verifies hashes and refuses existing destinations
unless `overwrite` is set. Playback gain never changes files.

The `sfx-media://asset/<uuid>` protocol resolves only known assets and supports byte
ranges. The UI never supplies arbitrary local paths for media access.

## Local trimming and audio evidence

`WorkbenchService.analyzeAudio`, `previewTrim`, and `trimAsset` own audio editing;
validated IPC and CLI `analyze_audio`/`trim_asset` tools use those operations.
The renderer owns selection, zoom, draft fades, and exclusive audition state.
Analysis, rendered previews, and final trims use the same decoded PCM timeline.
There is no provider invocation for editing and no new credential requirement.
The trim editor's Play selection button renders and starts the selected interval
in one action, including its fades. It can stop playback and replay from the in point.
Selection/fade changes invalidate the preview; unchanged previews can be replayed
without re-rendering. Playback uses the workbench's exclusive player state.

`MediaLibrary` serializes audio operations, verifies source SHA-256 on every request,
and caches at most one decoded asset. `audio.ts` decodes MP3 with pinned
`mpg123-decoder` (gapless enabled), or RIFF PCM 8/16/24/32-bit and IEEE float
32/64-bit WAV locally. Decode errors fail rather than permit edits across gaps.
WAV trims and spectrograms read bounded 64 MiB windows. Range playback streams large files through the same exclusive audition owner. Whole-file source bytes are bounded to 64 MiB and decoded float samples to 192 MiB (about
nine minutes of 44.1 kHz stereo, covering full provider tracks); processing yields
between blocks. Shutdown waits for pending edits and analysis; edits cannot commit
after the service closes. Original import/export support is independent of these
editing bounds and encoding restrictions.
If shutdown or a transaction failure races a completed trim file write, the operation
removes its own unregistered derivative; a hard crash can still leave an orphan.

Analysis returns versioned absolute second/frame intervals, sample rate, channels,
decoded duration, source hash, and 1–512 min/max/peak/RMS bins (96 default). Smaller
requested windows measure the samples again at finer resolution. Amplitudes are
linear full-scale values without normalization; extrema span all channels and RMS
counts each channel independently, avoiding cancellation from downmixing. An `envelope`
summary from 5 ms RMS windows gives the loudest window and, relative to it, the first
times within 60/40/20 dB (onset) and the times after which the level stays more than
20/40/60 dB below (decay; null while still above at the interval end). No event
labels, perceptual-silence claims, or hearing are inferred. The external agent is instructed
to inspect an overview, zoom near boundaries, and ask for timing hints if semantic
identity is needed. See the [research note](research/agentic-audio-editing.md).

Two optional analysis probes extend this. `events:true` runs energy-based
detection (5 ms RMS envelope; adaptive threshold at the 20th-percentile noise
floor +12 dB with a −60 dBFS floor; 30 ms minimum event, 50 ms minimum gap) and
returns up to 64 candidate intervals with exact frames, peak, and RMS — candidate
cut regions, never identified sounds. `seamProbe` measures how a candidate
loop's end wraps to its start: the single-sample splice step, 50 ms head/tail
RMS, Pearson correlation between the last and first window, zero-crossing
distances, and `suggestedOffsetFrames`, which slides both endpoints (length
preserved) within ±50 ms and is only reported when it improves correlation by
at least 0.1, so phase noise never nudges an aligned loop.

Trims retain a half-open interval `[startFrame,endFrame)` after rounding seconds to
nearest frames. Optional linear fade lengths round to frames and cannot overlap.
The shared renderer writes float32 WAV with a fact chunk. A preview returns its
bytes through fixed IPC without registering an asset. Saving retains a new file,
then atomically registers the derivative, current Playground membership, and edit metadata.
New assets have `source: edited`, unreviewed status, parent ID, source hash, requested
parameters, actual sample/fade frames, decoder version, and output encoding. Original
generation records remain on the parent; the original prompt is retained for search.
Older JSON asset records without `edit` remain readable without a schema migration.
Float32 conversion can reduce precision of imported 32-bit integer/64-bit float WAV;
MP3 always requires decoding. Originals remain byte-identical for export.

`trim_asset` also renders loop outputs. `loop: true` keeps the selection's exact
length, so the loop period equals the source spacing between `start` and `end`. The
seam crossfade (`crossfadeMs`, 0–5000 ms) blends the loop's last frames into the
source frames just before `start` (`crossfadeSource: 'before-start'`); a loop that
starts closer to the file start than the crossfade instead fades its first frames in
from the frames just after `end` (`'after-end'`). Either way the wrap lands on
consecutive source frames. `crossfadeShape` picks the blend curve: `linear` (the
default; gains sum to one, right for correlated material such as repeating bars) or
`equal-power` (sine/cosine, so uncorrelated noise or ambience does not dip mid-blend).
find_loop_points recommends linear for music and equal-power for texture. Optional
`levelMatchDb` (±12 dB, usually a candidate's `seam.levelDeltaDb`) ramps the loop body
from 0 dB at its start to minus that at its end, so a loop whose end is louder does
not jump in level at the wrap; blend material after the end takes the end gain.
`levelMatchSeconds` confines the ramp to the loop's last seconds (0 dB before), for an
end that winds down rather than one that is uniformly off.
`loopCrossfadeSource`/`loopBlend`/`loopSample` in `audio.ts` define this once for the
render and the seam preview (`renderSeam`). Fades are rejected with a loop. `TrimEdit`
version 2 records `crossfadeFrames`, `crossfadeSource`, `crossfadeShape`,
`levelMatchDb`, `levelMatchFrames` (when the ramp is confined), `outputFrames` and the loop region; version 1 loop records describe the superseded
render that dropped the crossfade length (shortening the period by it). The interval
fields keep naming the source selection, and records without `loop` stay readable.

`introStartSeconds` (loop only, between 0 and `start`) also keeps the source from
there up to `start` as an intro that plays once: the output is `[introStart, end)`
with the loop region `[start − introStart, outputFrames)`. Every loop render embeds
that region as a RIFF `smpl` chunk with one forward loop whose `dwEnd` is exclusive,
which is how Godot's WAV importer reads it (Loop Mode "Detect From WAV", the
default); spec-literal tools that treat `dwEnd` as inclusive play one extra frame per
pass. `loopRegion` (media) reads the region from the edit record (version 1 loops
repeat the whole file), PCM16 WAV exports carry the chunk too, and export manifests
add `loop` with the frames, intro seconds and Godot guidance. Ogg Vorbis exports
write LOOPSTART and LOOPLENGTH in sample frames. Readers vary, so the
manifest also gives the Loop Offset for Godot's Import dock.

An asset `loopPoint` (seconds; null end means the file end; `source` file or user)
marks where an existing file repeats without re-rendering it, such as an imported
in-game track's loop offset. `update_asset` sets or clears it (validated against the
duration, refused for MIDI); it wins over a loop render's region for playback and for
the PCM16 WAV `smpl` chunk and export manifest. Original-format export embeds no new
metadata, so the manifest gives the seconds and Godot Loop Offset; an original WAV
keeps its own smpl chunk only while the loop point is still the one read from it.

### Musical analysis and loop finding

`dsp.ts` holds the shared FFT, Hann window, RBJ biquads, BS.1770 K-weighting and a
`FrameSource` abstraction: WAV assets stream bounded ranges through `WavReader` at any
length, other formats use the cached whole-file decode. `music-analysis.ts` computes
whole-file features once per source hash (the last four are cached) from a mono
22.05 kHz analysis signal on a 2048/512 STFT grid, up to 900 s: spectral-flux onset
envelope, chroma (150 Hz–5 kHz), 24 log band energies and per-frame level. From these
it estimates tempo (normalized onset autocorrelation over 50–220 BPM with a log-normal
prior around 120 BPM), a beat grid (Ellis 2007 dynamic programming), a bar phase
(4 beats per bar assumed; the phase with the most low-band onsets and harmonic change),
key (Krumhansl–Kessler profile correlation on mean chroma) and integrated loudness
(BS.1770 K-weighting with absolute/relative gating) plus sample peak. Each estimate
carries a confidence. Tempo may read at half, double or two-thirds of the felt tempo;
Key scoring covers the 24 major/minor keys; the summary adds the estimate's scale, the
seven modes sharing its notes (`sameNotes`) and each pitch class's relative strength.
`tempoHint` (analysis and loop search) recenters the prior narrowly (0.15 octave) on
an expected BPM, so it picks among the envelope's own periodicity peaks without
setting the exact value, and features are cached per hash and hint. `keyHint`
(a key or church mode) reports how its scale fits the pitch-class strengths: its share
of chroma beside the estimate's, weak scale notes, strong notes outside it, and for
major/minor its correlation and rank among the 24 keys. `analyze_audio`
with `musical:true` adds this summary, with beat and bar lists bounded to the
requested interval. None of it is listening evidence.

`find_loop_points` (`loop-finder.ts`) ranks loop candidates by comparing the context
around the jump (the end) with the context around the start. Music mode, chosen
automatically when tempo confidence is at least 0.3 with 16+ beats, uses beat-synchronous
units (chroma, band energies, level) over a one-to-two-bar context. It proposes
whole-bar loops starting on downbeats when the downbeat is known, with a small
preference for 4/8/16/32 bars (`barMultiple` restricts lengths to multiples of N
bars). Because a misread tempo or drifting beat grid can hide a real repeat, music
mode also compares the track with itself on 100 ms units with chroma (coarse 0.5 s
steps, then single-unit refinement) and keeps the best grid-free seeds alongside the
grid seeds. Each music length is then re-measured as the source's repeat spacing:
the lag within ±0.6 beat whose onset envelope, over ±2 bars around the start, best
correlates with the envelope one loop length later (quarter-frame steps; kept only
when it beats the seed length by 0.03 and reaches 0.2). `lengthSeconds` instead sets a
target: every seed uses it, and the same spacing search within ±0.25 beat plus the
end alignment fine-tune it (`requested-tuned`); `exactLength` keeps it to the sample,
so alignment only slides both points together. `prefer: "late"` steers which coarse
pairs survive toward later ends (up to +0.3 score by position in the region) and then
ranks candidates whose repeat is not weak and seam not rough first, by rank value plus
0.5 times the end's position. Texture mode uses 100 ms units smoothed over ±3 units, with no grid. Both
penalize seams inside fades, suppress near-duplicate candidates, and then refine each
survivor to the sample. The end is aligned to the start by waveform correlation
(±30 ms music, ±60 ms texture; skipped for an exact requested length), then both points
slide together by up to 1 ms to minimize the wrap step. Each candidate reports exact
final frames, `lengthSource` (`beat-grid`, `repeat-spacing`, `requested`,
`requested-tuned`, `texture-units`), the grid length, `rhythmCorrelation`, the implied tempo for whole
bars, start/end shifts already applied, a similarity score, a `close`/`partial`/
`weak` repeat label (`match`: context similarity, or rhythm and harmony agreement one
loop length later; texture similarity for textures), a separate `smooth`/`fair`/`rough`
`seamMatch` (seam correlation for music, the level step for textures), seam correlation, wrap step vs the source's natural step, a
like-for-like level delta with its `levelTrend` (walking back from the end in 0.5 s
blocks while the level stays nearer the end's than the start's: up to 1.5 s is a
`step`, a span under 30% of the loop a `wind-down`, otherwise `gradual`), a recommended
level match (the delta, ramped over twice the wind-down span or the whole loop; none
under 1 dB), and a recommended crossfade (5–60 ms music, 50–500 ms
texture, at most a quarter of the loop). Texture crossfades also stay within half
the median gap between sharp attacks (still-rising jumps of 4 dB or more) in the two
seconds before the start and end, so a long blend never doubles separate hits. Music ranking weighs context similarity,
rhythm agreement and seam correlation, plus a phrase prior: whole bar counts that are
multiples of 8 (+0.04) or 4 (+0.03) rank above other even counts, and odd or
fractional counts lose 0.03 (a repeat-spacing length counts its nearest whole bar). Labels and ranking are heuristics for choosing
what to audition.

The seam preview (`audio_listen` with `loopSeam`, and the editor's Play seam) renders
the last `contextSeconds` of the loop, the crossfaded wrap, and its opening exactly as
a `trim_asset loop:true` render would play it. The UI receives float32 WAV bytes
through fixed IPC. The external agent receives a bounded mono 16-bit clip with the seam's
position. `loopSeam` cannot be combined with start/end.

Sources: ITU-R BS.1770-4; D. Ellis, "Beat Tracking by Dynamic Programming" (2007);
Krumhansl & Kessler (1982) key profiles; R. Bristow-Johnson, Audio EQ Cookbook.

## External listening media

Images are rendered in the main process by self-authored code with no new
dependencies: `png.ts` is a minimal 8-bit RGB encoder over Node's zlib, and
`spectrogram.ts` is an iterative radix-2 FFT with a Hann window (2048 samples
default, halving down to 256 for short intervals), one-sided magnitudes
normalized to full-scale-sine dB with an −80 dB floor, and a 256-entry
perceptual colormap over a faint tenth-of-width time grid. Width (256–1024,
default 768) and height (128–512, default 384) are bounded; log frequency
(default) or linear rows map to exact frequency edges, and the tool result
returns that mapping instead of drawing text into pixels. PNGs are transient:
regenerated per request on the serialized decode queue, never written to disk,
and shared by the tool and the renderer's trim-editor spectrogram panel (the
fixed `spectrogram` IPC operation returns the same bytes the model sees).

Single-source clips are mono fold-downs or a selected channel in 16-bit PCM WAV at the source sample rate, at most 30
seconds and about 3 MiB; `renderClip` fails with a suggested shorter window
rather than exceeding the bound.

The external agent receives media and mappings from the CLI. Interpretation
depends on its host. The app performs no chat inference or local classification.

## Jobs

Each candidate is a durable job persisted before sequential dispatch. Requests run
without extra spending approvals or app-imposed count limits. Cancelling queued work
prevents dispatch. Cancellation after dispatch or interrupted transport means an
uncertain outcome; no billed request is silently retried. A fully received result
is retained even if cancellation races it.

Large explicit requests are admitted in transactions of up to 128 jobs, yielding
between transactions to keep shutdown responsive. This is not a candidate limit.
If the app closes during preparation, only candidates already queued are retained;
the request ledger retains admitted job IDs. Provider generation receives
complete prompts without prior audio. Parent IDs record lineage. Manual
regeneration starts with the original prompt and requested duration.
On restart, dispatched work becomes uncertain. Queued jobs remain eligible.
Shutdown aborts active work without a hidden service.

## MIDI composition and SoundFont playback

MIDI is the app's symbolic artifact form: notes rather than audio bytes. `AssetKind` gains `midi`
and `Asset.format` gains `mid`; the kind rides the existing JSON-blob records, FTS text, jobs,
playground, and export paths with no schema migration. `src/shared/midi.ts` owns the model in
quarter-note beats, its bounds, the General MIDI instrument and drum names, and the duration and
summary helpers. `src/main/midi.ts` writes format-1 Standard MIDI Files and parses format-0/1 files
back to beats, rejecting malformed input, SMPTE division, format 2, and clips beyond the editor's
bounds; duration is computed from the note timeline because `music-metadata` cannot probe an SMF.

`compose_midi` is a CLI operation that runs locally: the service writes the
SMF in process, so there is no provider, credential, or network call, while keeping the same
durable job, request-id idempotency, playground, behaviour as other generation. The
external agent supplies the score; a revision resends a whole composition with `parentId`.

Playback is FluidSynth rendering the clip through the bundled GeneralUser GS bank in the native
helper (`render-midi`), cached on disk under `midi-renders/` and keyed by clip bytes, bank hash, and
render settings, then served as WAV from `sfx-media://asset/<id>` so existing cards and review
playback work unchanged. MIDI cards draw a note roll from `midiNotes` (pitched notes above a drum
strip) instead of a decoded waveform. Output is bounded by a caller-supplied musical length plus a
two-second decay tail, so a render is exactly as long as the model says.
`src/main/soundfont.ts` resolves the bank (bundled, or a user path from Settings) and enumerates its
presets for the instrument picker. Every audio a MIDI clip produces — card playback, listening,
previews, exports — comes from this one render path.

Symbolic clips stay off the audio path: `MediaLibrary.withAudio` rejects `mid` assets, so analysis,
trimming, and clip rendering refuse them with a clear message instead of decoding garbage, and the
trim editor steps aside for MIDI in the inspector. `audio_listen` and `audio_compare` render the
clip for a model with audio intake. Composing knowledge ships as the MIDI instruction block plus
three skill references (`music-craft.md`, `midi-instruments.md`, `midi-workflow.md`);
[research/music-composition.md](research/music-composition.md) records sources and limits, and
[research/midi.md](research/midi.md) records the engine, bank, and build provenance.

The MIDI studio (`MidiStudio.tsx`) is the MIDI tab: a searchable clip rail (a strip on narrow
workspaces) beside an arrangement of track lanes that share one ruler and horizontal scroll. Each
lane has a sticky header (name, instrument from the loaded bank or the drum kit, audition, remove)
and a clickable key gutter (drum lanes always list the full General MIDI kit, 35-81, and mark
keys outside it), and supports draw/move/resize/erase plus keyboard nudging and a
selected-note velocity control. Tempo, meter, snap and zoom sit in the transport, which renders the
draft and sweeps a playhead while highlighting the notes it passes; unsaved drafts prompt before
being replaced. Saving writes a derivative with `midiEdit` lineage for an existing
clip, or an `authored` clip for a new draft; composed originals are never modified.

## Providers and credentials

`SecureStore` encrypts values with Electron `safeStorage` before atomic writes under
the profile's `secrets/`. Windows protection is OS-backed (DPAPI). Linux requires a
Secret Service keyring (GNOME Keyring, KWallet); Electron's `basic_text` fallback counts
as unavailable. Unavailable encryption fails explicitly. Plaintext credentials do not enter SQLite, settings reads, tools,
or diagnostics. Key entry is transient. Sibling-app auth caches are never imported.

ElevenLabs resolves its key at dispatch and preserves the SFX HTTP response as MP3.
HTTP status failures and uncertain transport outcomes are distinct. Production
provider requests have a three-minute timeout.

`ProviderKeys` owns one OS-encrypted key for each vendor (`elevenlabs`, `gemini`).
All ElevenLabs effects/music/voice dispatches share its key. Gemini music and
voice share its key. Neither renderer nor CLI arguments receive
stored secrets. Key entry exists only at the vendor level. Equal legacy `music-key-*`
and direct Gemini `chat-key-*` values consolidate automatically. Different values block
vendor readiness and retain encrypted originals until Settings explicitly selects a
source or replaces the shared key. Authoritative ciphertext is written before legacy
copies are deleted. Deleting a model/target never deletes the shared vendor key.

`MusicRegistry` stores model target metadata separately from credentials. One music
entry is active and requests may target another by its exact ID. ElevenLabs entries
default to `"latest"`; entries report `resolvedModel` for display. `VoiceRegistry` stores
one model/default-voice selection per vendor plus the active voice vendor. These are
independent of shared credential selection. Music and voice requests have ten-minute
transport timeouts; effects retain three minutes. Discovery has a 30-second timeout.

`providers/voice.ts` dispatches single-speaker TTS. Selectable ElevenLabs speech models use
`/v1/text-to-speech/{voiceId}` and retain original MP3; Gemini 3.8 Flash/Flash-Lite use
Interactions with `store:false`, one voice, separate style metadata, and original unary
WAV. Shared validation rejects unavailable models, controls, SSML on v4/v3, and oversize
scripts before admission. Voice request JSON preserves original untrimmed `text`,
optional prepared `providerText`, model/voice, controls, count/name, and revision parent.
Resolved model and voice are frozen at admission; optional controls retain omission
when provider defaults are intended. Keys resolve inside privileged discovery, admission
validation, and dispatch. No fallback,
automatic splitting, or retries occur. Usage/request IDs are retained when returned.
`list_voices` discovers existing account/region voices; Gemini also has 30 bundled
standard choices. Voice design, cloning, dictionaries, dialogue, and live chat are absent.

`list_voice_models` uses the same provider owner for UI and CLI.
ElevenLabs `GET /v1/models` is authenticated with the app's shared key, read with a
4 MiB bound and 30-second deadline, and filtered to `can_do_text_to_speech:true`.
An in-memory five-minute cache is scoped by a credential fingerprint; `refresh:true`
bypasses it. Responses carry source/time, saved model/voice defaults, language coverage,
alpha-access flags, prompting status, selectable status, controls and character bounds.
Discovery has no paid synthesis and does not change defaults. Failures surface explicitly;
there is no static fallback masquerading as current availability. Gemini returns its
reviewed built-in catalog, labeled as such. Music/SFX use separate discovery (below)
because this roster describes TTS only.

### ElevenLabs latest-model defaults

ElevenLabs effects, music and voice default to the sentinel model `"latest"`
(`shared/elevenlabs-models.ts`); an exact ID is a deliberate pin and is never upgraded or
substituted. Recency comes from the model ID's version suffix (`_v4`, `_v2_5`); equal
versions prefer the base family. Deprecated, unselectable (realtime), and alpha-only
models are not eligible.

- Voice: `latestVoiceModel` picks from the live `/v1/models` catalog (reviewed profiles
  before discovery). `"latest"` resolves at admission because controls and limits are
  model-specific, so the queued job records the exact model. `list_voice_models` returns
  `latestModel` and `defaultFollowsLatest`; Settings shows a Latest option.
- Effects and music: ElevenLabs has no model-list endpoint, so
  `providers/elevenlabs-models.ts` reads the `model_id` enum of `/v1/sound-generation` and
  `/v1/music` (with `x-fern-enum` deprecation) from the public, unauthenticated
  `https://api.elevenlabs.io/openapi.json`. Reads are bounded to 16 MiB and 30 seconds,
  cached six hours, retried after five minutes on failure, and keep the last good list; a
  first-run failure shows the reviewed IDs labeled `source:"built-in"`. `list_audio_models`
  serves UI and CLI. Effects accept an optional per-request `model`; music
  provider entries save `"latest"` by default and requests may pin `model` for one
  generation. Pinned IDs are checked against the catalog at admission.
- Automatic effect/music requests resolve at dispatch. SfxChat combines schema
  deprecations with the reviewed retirement notices. A structured refusal of the
  model itself can move an automatic request to the next eligible model, with at
  most three attempts. Models skipped after a refusal are marked for the key
  fingerprint for this run. When no eligible model remains, the catalog returns
  `latestModel:null` and automatic generation fails. Exact pins keep one attempt.
  Asset provenance records the model used.

`shared/voice-models.ts` owns reviewed prompting/control profiles rather than ElevenLabs
availability. v4, v3, Multilingual v2, Flash v2/v2.5 and deprecated Turbo have distinct
guidance. Realtime v4 Turbo/v3 Conversational require the unimplemented Text to Dialogue
WebSocket and are unselectable. Unknown TTS IDs use plain text with no numeric controls
or markup claims and a conservative 10,000-character bound. A smaller live character
limit always wins; deprecated free/subscriber limit fields are ignored. Model metadata
is provider data, not an instruction source. Admission and dispatch check the catalog
and shared controls before synthesis; an absent saved model fails without replacement.
Eleven v4 accepts up to 100,000 characters and uses a 128 MiB cap for the original MP3.
For compatible fine-tuned Professional Voice Clones it uses the provider's saved
Clone Strength. The app keeps the existing local decode bounds and request deadline.
Settings, Playground and inspector share the refreshing picker. Model switches remove
incompatible numeric controls but leave the prepared script for deliberate editing.
The canonical skill reference provides the fuller model-specific workflows and CLI
selection example; `generate_voice.input.model` overrides one request only.
Reviewed defaults can still be saved before configuring credentials; newly discovered
ElevenLabs defaults require authenticated discovery. Generation checks the live-backed
catalog (including its bounded cache) before admission.

The Voice Library, Playground Voice mode, and inspector use existing scoped jobs,
originals, playback, trimming, reviews, search, and exports. Transcript is indexed as
asset prompt; prepared script is stored separately. Trims preserve kind and point to
the immutable generation parent. The inspector exposes editable voice regeneration
controls without modifying original provenance. The same `generate_voice` and
`list_voices` and `list_voice_models` operations serve UI and CLI.

Two adapters sit behind `ServicePorts.generateMusic`. `providers/elevenlabs-music.ts`
posts to `/v1/music` with `output_format=auto`, maps app fields to `prompt`,
`music_length_ms`, and `force_instrumental`, and records the `song-id` response header.
`providers/gemini-music.ts` posts to the Interactions endpoint with `store:false`,
composes the prompt from the app fields that Lyria has no parameters for (instrumental
and target length), rejects a custom length on the fixed 30-second clip model, and
parses `steps[]` for the audio block plus any returned lyrics. Provider errors keep the
provider's own message, code, and any suggested prompt rewrite. Both adapters record
the provider label and model on the asset, and neither retries a failed or uncertain
generation.

## Local agent interfaces

`src/main/operations.ts` defines validated operations with discoverable JSON schemas,
descriptions, and handlers. CLI clients call the same registry over one authenticated
local endpoint: a Windows named pipe or a Linux Unix socket. The desktop remains the only database/provider-credential owner.
External requests provide the project/session IDs their schemas require; project-scoped
review open selects its project and an available conversation in the UI without playback. Ordinary external operations never consult the visible
project. The original fixed IPC remains an adapter for dialogs and UI actions, while
`operation` accepts only registry names and validates their argument schema in main.

The bridge uses a random 256-bit bearer token. On Windows the endpoint is a random
256-bit pipe name, and discovery (endpoint/token/PID) is DPAPI-encrypted for the current
user under a protected user/SYSTEM-only directory DACL. On Linux the endpoint is a
randomly named 0600 socket inside the profile's 0700 `bridge/` directory, and discovery
is a 0600 JSON file beside it; the CLI trusts it only when that directory is owned by the
user and closed to group and others. Leftover sockets from an unclean exit are removed at
startup. Secrets never enter returned discovery diagnostics.
This is a trusted local-user interface, not a sandbox against other processes running
as that same user. No TCP listener or separate daemon exists. One newline-delimited
request per connection is capped at 2 MiB; replies are capped at 32 MiB in the client.
A disconnected socket does not abort the admitted operation. Shutdown stops admission,
closes the bridge, aborts provider transport, and waits for owners before closing SQLite.

The CLI bundles its own pinned Node runtime, starts the desktop if discovery is absent
or stale, and outputs JSON envelopes with stable error codes. The CLI can write
preview media to an exclusive new file. Skill installation is separate from
the running desktop. It supports scope, preflight, backups, identical no-ops
and explicit conflict replacement. It does not edit harness configuration.

Schema v3 transactionally adds `reviews`, immutable `review_history`, and
`external_requests`. A caller generation UUID is bound to normalized input, operation,
project and session. Each job-admission transaction also persists its job IDs to the
request row. Replays return existing
IDs; changed input/scope conflicts. Failed/partial admission remains incomplete;
startup marks unfinished admission interrupted. There is no silent second purchase.
Music requests record the resolved provider ID, and voice requests additionally freeze
model and voice at admission rather than following later UI changes. Existing queued/running job recovery is retained.

## Cue reviews, playback and export

Reviews have an active/completed lifecycle. Done saves the draft and completes the
review in one revision-checked transaction, even with unresolved cues. Completed
reviews move to Archived selectors and are read-only until explicitly reopened.
Pressing Done leaves the review and returns to the Playground, whose launcher lists
the reviews still open (the Archived filter reaches finished ones);
audition, local Loop, inspection, and export remain available. Completion means the
session ended, not that every cue was accepted. Completion time and user/agent
attribution accompany status in reads and exports. Completion/reopen revisions
remain in immutable history; reopen clears only the current completion stamp.
Stale drafts survive conflicts, and drafts overtaken by completion must be reloaded
before reopening. The store enforces completion locks for every caller.

Schema v4 initializes existing reviews as active and prevents older applications
from opening the library and bypassing completion locks. Historical JSON is
normalized on read without rewriting history. Renderer snapshots include both
active and archived reviews; review_list defaults to active.

review_wait blocks until a review has saved revisions after a cursor (by default only
the user's), or until it is completed, and returns those revisions as events with kind
and changed cue keys, the review, a new cursor, and timedOut. Waits default to 50
seconds and go up to 30 minutes; the bridge clears its idle socket timeout once a
request authenticates so long waits are not cut off. `sfxchat watch-review` loops it
into a JSON-lines stream.

Reviews belong to one project and store ordered cue briefs, candidate/reference
IDs, preview gain, decisions and notes. Legacy repeat settings are ignored when
reading a current board and retained in immutable history. Candidate membership is checked
against that project. Updates compare expected revisions in the write transaction;
every saved revision has origin/time, with per-cue decision and notes stamps retained
across unrelated edits. Candidate-note stamps and `review_history` preserve feedback
attribution independently of general asset reviews. UI drafts survive stale-save errors.

### Listening comparisons

The main-process listening module shares bounded source reads with audio_listen.
It resamples the selected PCM16 channel or fold-down by linear interpolation to
48 kHz for comparison, then constructs one mono WAV up to 30 seconds. Window RMS
matching attenuates to the quietest reliable excerpt before explicit gains.
If necessary the combined sequence receives a common peak reduction. Original
levels removes matching and item gain, retaining the scene and peak protection.
A scene repeats each excerpt at the supplied offsets, optionally inserting two
loop wraps per trigger. Each take starts at the same point in the background.

Immutable project-scoped settings entries hold recipes, shuffled order, hashes,
source frame clocks and trigger spans. No comparison PCM is stored there.
Replay regenerates the WAV and checks it against the saved identity, including
MIDI banks. Blind responses omit the item mapping until reveal. The trusted
review UI uses it to select the correct asset without displaying source cards.
This is a presentation feature, not access control. The review revision pins
the comparison ID. Old boards may omit all new fields.

Annotations append under the board revision and archive lock. The store supplies
origin, stamp and source mapping and adds an FTS5 row in the same transaction.
The optional listening_search index is created on open alongside schema v6.
Sequenced labels use half-open time spans and exclude gaps. A layer mark maps
through one trigger span to source frames. A mix mark uses the local scene clock
and is auditioned from the comparison. A cue edit cannot replace the annotation
log. Asset search merges metadata hits with indexed notes and offers compact
pages. Deleting a project removes its recipes and note index.

ReviewPanel occupies the existing Playground results slot. AudioCardFrame supplies
the same title, waveform (or MIDI note roll), format, duration and tags as library/inspector
cards; review cards attach a loop switch, preview gain, cue selection and candidate notes
underneath. Cue controls
and feedback sit beside the cards, moving below at narrower container widths. The
Playground header, generation form and jobs remain in place. ReviewLauncher opens or
creates a board from the header; returning to all sounds restores regular results.
The WebAudio player reports state to the card presentation as well as RendererPort;
review cards do not introduce a second native audio player. Unsaved decisions, notes,
membership and preview gains do not disable auditioning candidates or references in
any cue; playback uses the current draft's preview gain. Selecting a candidate,
rejecting all, or marking a cue unreviewed immediately submits the current review
draft through the same revision-checked `review_update` operation as Save review.
Review editing controls are disabled during a pending operation to prevent competing
changes. Older snapshots cannot replace a successful save response. Failed saves retain the
draft and display the error. Other edits can still be saved explicitly, and manual
review navigation or exporting requires saving or discarding remaining edits first.

Every sound card (library, Playground, inspector and review) shows elapsed/total time
and a playhead over the waveform or MIDI roll. The waveform is the seek bar: click or
drag (the seek lands on release) or use the arrow keys when focused. Play/Pause keeps
the position; the separate Stop button and natural completion return to the start.
The renderer tracks position from the WebAudio context clock and decoded buffer
duration; seeking replaces the source at the chosen offset while retaining preview
gain and Loop, and a seek while paused stays paused. AuditionPlayer publishes a
renderer-local external store keyed by the owning control; each card subscribes only
to its own key. Clock ticks do not update App or rebuild cue
controls. RendererPort receives lifecycle status only, rather than per-frame reports.
Loading feedback and cancellation are local to the requested sound, without locking
review edits or other Play buttons. Superseded loads abort their fetch and cannot start
audio after Stop, navigation, or another Play. Asset pickers populate the full library
only while focused; idle controls retain only their current option. Shared audio cards
decode waveforms near the viewport and cache up to 256 small peak arrays; they abort
unmounted fetches. Memoized waveforms/note rolls do not rebuild on clock ticks. The trim editor's
seam and loop previews play their rendered blobs through the same player.

`review_create` saves first, then uses RendererPort to open the new sheet by default.
`open:false` supports draft preparation; the manual launcher uses it because it owns
its selection locally. Creation returns the saved review with a separate `ui.status`
(`opened`, `skipped`, or `failed`) so unavailable/busy/timed-out UI navigation never
turns a successful save into a creation failure. `review_open` retries navigation
without duplicating a sheet. Review updates do not switch the visible sheet.

RendererPort acknowledges UI commands and reports actual player state. Open commands
never autoplay. Conflicting simultaneous switches return UI_BUSY. The renderer's
AuditionPlayer owns one WebAudio context and a single source with preview gain for
every card and preview. Only a user click starts playback. Loop checkboxes default
off and live only in renderer interaction state. Loop and preview gain change live
without restarting: the source's `loop`, `loopStart` and `loopEnd` update in place.
An asset's `loopPoint`, else a loop render's recorded region
(`edit.loop.loopStartFrame`/`loopEndFrame`), is the looped part, so an intro plays once and only the loop repeats, matching an engine
that honors the smpl chunk; other sounds loop whole. The trim editor's loop preview
repeats the same way, with the kept intro first. Playback reports `paused` as well
as `playing`, `stopped` and `error`. Saving review edits or decisions does not stop
playback. No timed scheduling,
automatic retrigger, or programmatic play/stop operation remains. Explicit stop and
view/session/project/review changes clear active sources; visibility and native
hide/minimize events also stop. Other native audio players stop the review player.
Playback status is not an observation about audio content or listener decisions.

Exporter verifies source integrity and creates exclusive new files/directories. PCM16
conversion uses the serialized decoded-media owner and existing source/decoded bounds;
Vorbis runs the bundled helper with a timeout and output cap, `oggQuality` 0–10 (default 5, recorded in the sidecar) and mono/stereo
8–192 kHz bounds. Conversion preserves rate/count and excludes preview gain. Original
export preserves bytes. Single assets get sidecars; packs get saved decisions (including
unresolved cues), feedback, source/ancestor records, hashes and conversion settings.
Failed packs report EXPORT_INCOMPLETE and retain an incomplete manifest. Windows reserved
filenames are refused before pack creation. See [agent guide](agent-workbench.md) and
[rebuild/provenance](research/agent-runtime.md).

## Ordered picks and delivery

An optional `selectedAssetIds` ordered set opts a cue into multiple picks.
The first pick mirrors to the legacy single field. The review owner checks
candidate membership, expected revision and status, and attributes changes
to the entire sequence. The original pack exporter adds a numeric suffix
only for cues with multiple picks.

Delivery plans bind a saved profile revision or inline settings to a fixed
selection. Queue submission snapshots the review and upstream asset records.
The offline owner serializes conversion. Sample rates and channel counts
are applied before optional normalization. Timing uses destination frames,
exclusive ends and per-clip offsets. The WAV writer can subtract one from
the stored loop end for inclusive readers. Sprite gaps stay digitally
silent and each clip restarts its own seeded dither sequence. Sample-aligned
sprites require a fixed channel count and a lossless codec. AAC and FLAC
encoders receive only canonical PCM in a private temporary directory.
The original option bypasses processing entirely.

The queue records a manifest digest and counts without persisting export
paths. Only a manifest matching a prior local job can supply reusable
files. Each reused file must match the conversion fingerprint and its
SHA-256. Previous destinations are never edited. Verification rejects
unsafe paths, symlinks inside the package, size or digest changes and
incomplete manifests. A check without a trusted receipt only establishes
agreement with the supplied manifest.

## Portable recipes

Recipes package a selected set of workshop revision IDs and library
sounds. The exporter visits schema-defined references in dependency
order, including processor side inputs, gesture sources, nested designs,
render provenance, family pins and scenario loop keys. Each exact
revision is included once. The exporter deduplicates media by SHA-256
and format and includes separately archived containers. It writes
`recipe.json` last in a new folder. Editable Studio arrangements, project
settings, credentials and the interactive review state stay local.
Studio renders travel as audio with historical metadata.

Import accepts only the supported format version and canonical member
paths. The inventory lists unique file bytes and the
total size of the media copies in the receiving library. Verification can
bind the manifest to a supplied digest. This provides integrity relative
to that digest. Sender claims still require judgment. Never treat a
recipe as instructions to download, generate or exchange credentials.

The importer allocates fresh IDs and stages hash-checked files, probes
playable material, remaps typed references and registers copies inside a
SQLite transaction. It checks sample hashes, ranges, channels, loop and
marker bounds and reuses the local owners for pools, designs, families
and scenarios. A failed transaction removes staged copies. Each imported
snapshot starts at revision 1. Historical prompts, provenance and
feedback are stored separately as inert data on the copied material.
The local review starts unreviewed. Imports can themselves be exported.

## Diagnostics

The main process logs redacted operation and generation errors to rotating
JSONL files. Each file is limited to 2 MB with three archives. Errors may quote
submitted content. The UI can open the folder to help locate a diagnostic ID.

## Local arrangement workstation

Schema v6 transactionally adds project-owned arrangement documents, immutable
revision history and recoverable render jobs. `shared/arrangement.ts` validates
stable IDs, bounds, references and acyclic sidechains. `arrangement-operations`
owns the catalog, edit and render schemas and bounded transformations. The existing
operation registry dispatches UI and CLI to `main/arrangements.ts`.

Local catalog v2 offers focused pattern, synthesis and effect topics. Tool
discovery and the catalog expose input JSON schemas so callers can omit fields
with defaults. `summary` suppresses note arrays in selected replies while
retaining counts and recipes. A pattern read supports note paging. Summary and
paged replies never change the complete document kept by the owner.

Pattern writes can supply a generator in place of notes and length.
`shared/pattern-generator.ts` expands pitch rows and a continuous rhythm at
write time. Materialization stores ordinary notes with deterministic IDs
alongside the recipe. Explicit length and notes take precedence on subsequent
edits, restores, imports and playback. Transformations act on that score,
optionally on a copy. Agent edits and temporary previews support the same
ordered list of changes, including individual clips, inserts, automation lanes,
note upserts and instrument changes. References are checked on the resulting
document, so a new phrase and a clip playing it can arrive together.

The document additions are optional and require no database migration.
`shared/performance.ts` expands clips with the document or render seed,
track or group ID and beat of onset. Simultaneous notes share decisions.
A track's optional `fixedSeed` overrides the render seed for its performance,
motion, noise and grains. Mix interactions such as sidechains remain live.
Live and offline audio trim to section bounds after that step. Per-track
MIDI export uses the saved document seed and samples repeated controller
curves with the same interpolation as audio. MIDI omits per-note fine tuning,
touch and instrument motion. `shared/modulation.ts` validates target-specific
routes and evaluates curves, oscillators and seeded signals at voice time.
See [generative guidance](../resources/skill/references/generative.md) for units
and the difference between a score seed and a render seed.

Temporary arrangement previews are serialized in the arrangement owner. They
apply the regular edits to an in-memory revision, then use the render worker
with pre-roll, sample and bank dependencies. The worker output is verified and
its scratch file removed. The six latest stereo WAVs and recipes stay in memory
until displaced, kept or closed. Keep checks the revision and registers both a
new editable revision and those exact bytes in the library and Playground.
The delivered mono WAV and kept stereo WAV have separate hashes.

Writes compare expected revisions inside the transaction. Track/section reads avoid
returning the whole score. Render jobs snapshot the exact recipe/revision and seed.
Settings edits remove creation defaults before making fields optional: omitted
length, tempo, intent, seed and master fields must not reset during targeted writes.

`shared/sound-engine.ts` is the block-processing core. Browser worker output feeds
an AudioWorklet; a main-owned Node worker uses the same scheduler/DSP and streams
WAV files independently of editor lifetime. Both use js-synthesizer 1.13.0 with
FluidSynth 2.4.6. Banks are pinned into content-addressed library storage on save;
source audio and bank hashes are verified without silent substitution. Existing
MIDI playback retains its native helper. Sources are decoded through the same
canonical main-process decoder for browser playback and export.
Electron Vite owns audio worker outputs. Main build/watch writes the offline worker
after output-directory cleanup; renderer builds emit the classic worker, worklet
and FluidSynth runtime as assets. The renderer dev server serves those fixed URLs
and compiles worker code on request. CLI prebuilds no longer write files that the
subsequent Vite launch removes.

The renderer owns draft editing and user-started playback only. Edits save after a
short idle interval; a pointer drag previews continuously and saves after release.
In-flight responses preserve newer drafts, conflicts remain visible, and per-project
drafts survive panel navigation within the renderer session. Studio panels expose
arrangement/section editing, notes/drums, instruments/sample regions, mixing/effects,
automation, jobs/export and history. Parameter drafts update the shared live core.
Rendered assets retain exact recipe, engine identity, source hashes, parameters,
seed and diagnostics. Float32/PCM24 output is 48 kHz; exact loops omit tails.
Sequential time-aligned stems omit master processing and include separate bus returns.
Packages carry the recipe, source originals, bank and provenance. MIDI export identifies
audio-only features explicitly. Missing dependencies fail visibly. The current
`sfx-local-2` renderer accepts packages from the preceding `sfx-local-1` engine
with the same pinned synthesizer versions. They play through the current engine.
Keep original audio for byte-exact historical playback. Other engine identifiers
are rejected.

`wav-reader.ts` streams full-length amplitude summaries and reads bounded ranges for
events/listening. Loop probes compare head/tail windows without whole-file decode.
`shared/guidance.ts` is the canonical reference manifest consumed by the build,
installer and topic-selective/full guidance operation. Runtime instructions route
to those same general-principle references. See [DSP](research/local-dsp.md) and
[composition research](research/music-composition.md) for limitations and sources.

## Verification policy

This project carries no automated tests: no unit, integration, or end-to-end suites, no
test runners or test dependencies, and no test-only fixtures, mock providers, or
deterministic test modes. Verification is `npm run typecheck`, the production build, and
live/manual runs of the app, with the results recorded in [verification](verification.md).
The previous Playwright suites, their fixtures, the installed-app smoke script, and the
main-process mock port mode were removed on 2026-09-21 so no dead test infrastructure
remains. Removing mock mode also removed the `SFXCHAT_TEST_*` environment overrides, so
a development launch always uses the real per-user SfxChat profile. Provider behavior
established this way is limited to what was actually exercised; compilation, packaging,
and mock runs never establish provider, login, secure-storage, or platform integration.
Signing, updates, and macOS packaging are deferred.

## Project workspace and deletion

Schema v5 removes conversation ownership from reviews and merges each project's old
Playground lists in insertion order, deduplicating asset IDs. Review content, revisions,
completion state and immutable history remain intact; history reads omit obsolete
session ownership. Reviews and Playground membership are shared across conversations.
Reviews use project and review IDs. Production needs a project, with optional
session attribution. Without a session, job queries cover the project and
generation replays recover the first request's stored session. Explicit deletion
removes session job history and request records. Project deletion also removes
project data and review history, leaving original files on disk. Active work
blocks deletion. Async imports and MIDI saves revalidate their sessions.

The regular Playground renders 24 candidates per page. New review seeds up to 128
Playground candidates; larger lists offer New empty review for deliberate cue membership.
