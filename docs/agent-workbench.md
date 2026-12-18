# Local agent sound workbench

SfxChat includes a CLI for Windows x64 and Linux x64. It uses
the desktop app's library, credentials, jobs, and audition UI. No separate Node
installation, API key arguments, daemon, or remote service is required. The desktop
starts on demand and stays open when clients disconnect; closing it cancels active
provider transport with the existing uncertain-outcome rules.

## Portable workshop recipes

Use `recipe_plan` to inspect full dependencies, `recipe_export` to
create an editable package, `recipe_inspect` to check it and
`recipe_import` to create new revisions in a target project. Export and
import use the local queue. Read the [transfer workflow](../resources/skill/references/workshop.md#move-an-editable-recipe)
for what is copied, verification and the returned ID mapping.

## Install

Install the unsigned Windows installer and open a new terminal for the user PATH update,
or install the Linux .deb, which links `/usr/bin/sfxchat` to the bundled CLI. The Linux
AppImage cannot host agent integration because its mount path changes on every launch;
Settings → Agent integrations reports this instead of writing unusable paths. Examples
use Windows paths; on Linux pass paths such as `/home/me/game`.

```powershell
sfxchat help
sfxchat skill install --scope project --project C:\work\game --target codex --target claude --dry-run
sfxchat skill install --scope project --project C:\work\game --target codex --target claude
sfxchat skill install --scope user --target codex --target claude
```

The app's Settings → Agent integrations
provides the same install, preview, status, uninstall, conflict replacement, and
connection status operations. Existing diagnostic logs remain in Settings. A custom
skills parent is supported by `--directory C:\skills` or the custom directory field.
Use explicit `--scope project|user`; project scope requires `--project`. Custom
folders are used exactly as supplied, with a `sfxchat` child. Named targets can be
repeated, and duplicates are coalesced.

Project installs use `.agents/skills/sfxchat` and `.claude/skills/sfxchat`.
User installs use those directories under the user's home directory.
From 0.5 the CLI is the sole agent interface. Upgrading leaves harness configuration
alone. If an older version registered the server, remove the obsolete SfxChat entry
in the harness settings, then preview and refresh the skill.

```powershell
sfxchat skill status --scope project --project C:\work\game --target codex
sfxchat skill uninstall --scope project --project C:\work\game --target codex
```

Identical installations do not write files. Differing skill files require `--force` and
get a backup beside the original when replaced or removed. All targets
are preflighted; concurrent edits are checked again before each write. If a later
write fails, earlier writes may remain and their backups can be restored. Uninstall
removes only known installed files; custom files and
backups remain. Use status after resolving any partial installation.

## CLI

### Completing and archiving reviews

Done saves pending edits and completes/archives a review atomically, including
reviews with unresolved cues. Completed content is locked until Reopen; playback,
local Loop, inspection, and export remain available. Completion means the session
ended, not that every candidate was accepted. Both users and agents can finish or
reopen reviews, with attribution retained in immutable history.

- `review_complete` takes projectId, reviewId, expectedRevision, and
  optional final content. `review_reopen` takes the same scope and revision, without content.
- `review_update` refuses completed boards with REVIEW_COMPLETED; stale writes
  return REVISION_CONFLICT. Reconcile before retrying; never silently reopen.
- `review_list` accepts status: active (default), completed (archive), or all.
- Reads, history, waits, and export manifests expose status, completedAt, and
  completedBy (user or agent; completion fields are null while active).
- `review_wait` blocks until the review has saved revisions after `afterRevision`
  (default: the current revision), by default only the user's (`from: "any"` includes
  agents), or with `until: "completed"` until it is completed, which the user does by
  pressing Done. It returns `events` (revision, origin, time, kind created/saved/
  completed/reopened, status, and changed cue keys), the current `review`, a `cursor` to
  pass as `afterRevision` next time, and `timedOut`. `wait` is seconds: default 50
  (under common client tool timeouts), up to 1800. An already-completed board satisfies
  `until: "completed"` immediately.
```powershell
sfxchat status
sfxchat guidance
sfxchat tools
sfxchat call projects_list
sfxchat call project_create --json '{"name":"Game sound design"}'
sfxchat call session_create --input C:\work\session.json
sfxchat watch-review <projectId> <reviewId> [--from user|any] [--once]
```

Normal results are one JSON object: `{ "ok": true, "result": ... }`. Failures are
`{ "ok": false, "error": { "code": "...", "message": "..." } }` with exit code 1.
Use JSON files to avoid shell quoting surprises.
`watch-review` is the exception: it holds one connection and prints JSON lines
(`watch.started`, each review event, `watch.retrying` while the app is unreachable,
then `watch.ended`) until the review is completed, or after the first events with `--once`.
`tools` returns current descriptions and JSON schemas.
Use `sfxchat tools audio_listen` to fetch just one schema.
Use `sfxchat call audio_listen --input region.json --media-out sample.wav` to
save media separately. The CLI creates a new file exclusively, leaving the
mapping, path, byte count and MIME type in JSON. This also works for
`audio_compare`, `arrangement_preview` and `spectrogram_view` (PNG).
Remove temporary files after consumption. Only claim to have heard the result
if the host actually provided it to an audio-capable agent.

Use `workspace_selection` with projectId for the visible view, selected asset,
open review and the comparison tray’s excerpts. It returns a cursor. To wait
for a change supply that cursor as `after` and `wait` in seconds (0–1800).
A different project or disconnected renderer yields a null selection.
Workshop selections include the visible page and available document, layer,
range and draft state. Use `workshop_open` to navigate to a precise result
without playback. Check requestId, pending and the reported target before
assuming it opened. See [editor handoffs](../resources/skill/references/workshop.md#share-an-edit-with-the-user).

Operations cover projects/sessions, generation and jobs, imports, library search and
metadata, Playground ordering, analysis, trimming/loop derivatives, spectrograms,
bounded audio clips, cue reviews, playback status, exports, and guidance. External
operations always carry the project/session context their schema requires. Switching
the displayed project does not change a caller's context. Showing a review, recording brief or
Workshop target can intentionally switch projects. Concurrent UI switches can return
`UI_BUSY`; retry after checking status. General library operations remain independent.

`generate_voice` uses the same generation envelope below. Its `input` contains exact
`text`, optional separate `providerText`, `providerId` (`elevenlabs` or `gemini`),
`model`, `voiceId`, optional Gemini `style` or supported ElevenLabs numeric controls,
`count`, `name`, and `parentId`. Omitting model/voice uses saved defaults, frozen at
admission. `list_voices` accepts providerId, search, language, and pageToken without
project/session scope. `list_voice_models` accepts `providerId` and optional `refresh`
without project/session scope. ElevenLabs uses its saved key and a live TTS catalog
(up-to-five-minute cache); Gemini returns a labeled built-in catalog. Read each entry's
`selectable`, `note`, `guidanceStatus`, `controls`, `maxCharacters`, `languages`, and
`requiresAlphaAccess`, then put an exact selectable ID into `generate_voice.input.model`.
The response also includes `latestModel`, the resolved saved `defaultModel`,
`defaultFollowsLatest`, and `defaultVoiceId`. Omitted models follow the newest model
unless the user pinned one. `list_audio_models` (`kind` `effect` or `music`, optional
`refresh`) lists ElevenLabs sound/music IDs from the official public API schema with
`latestModel`; `generate_sounds` and `generate_music` accept an optional `model` pin. Discovery does
not generate speech or change defaults. New/unreviewed IDs accept plain text only;
realtime variants cannot use this workbench's speech transport. Missing models and
failed discovery are explicit errors, never automatic replacements of a pinned model.
`list_voice_models` discovers speech models only.
`guidance` includes canonical voice references, roster/defaults,
and schemas; read the applicable provider document before preparing speech. One shared
vendor key is configured in Settings, never in CLI requests. Voice libraries,
review/export operations, and transcript search use the same scoped asset operations.

```powershell
sfxchat call list_voice_models --json '{"providerId":"elevenlabs","refresh":true}'
sfxchat call list_voices --json '{"providerId":"elevenlabs","language":"en"}'
```

Read the model-specific reference returned
by `guidance` before preparing speech: v4/v3 tags differ from legacy narration/Flash
prompting, and supported controls change with the model. Per-request model selection
preserves the user's Settings defaults and is frozen in admitted jobs.

Generation input has this envelope (replace IDs with real IDs):

```json
{
  "projectId": "<project UUID>",
  "requestId": "<new UUID retained by the caller>",
  "input": { "prompt": "One-shot ceramic token landing on oak, close dry clack with a short ring.", "count": 1, "duration": 2, "loop": false, "influence": 0.3 }
}
```

Generation returns admission status and durable job IDs without waiting for provider
completion. Generate a new random request ID for each new request and preserve it. Exact replay returns the original admission
and jobs; altered arguments or scope return `REQUEST_CONFLICT`. Admission can be
`admitting`, `admitted`, `incomplete`, or `interrupted`, with partial IDs and error
details retained. `incomplete` is an operation result, not permission to buy another
batch. A timeout or disconnect does not cancel admitted jobs. Use `inspect_jobs` or
`jobs_wait` (up to 30 seconds), and `cancel_job` for explicit cancellation. Running
jobs interrupted by app shutdown become uncertain; queued jobs remain eligible on
restart. An uncertain request is never silently repeated. Music provider selection
is pinned at admission; changing the active provider cannot redirect queued work.

Stable errors include `INVALID_ARGUMENTS`, `INVALID_PATH`, `REQUEST_CONFLICT`,
`REVISION_CONFLICT`, `DESTINATION_EXISTS`, `EXPORT_INCOMPLETE`, `INSTALL_CONFLICT`,
`UI_BUSY`, `UI_UNAVAILABLE`, `UI_TIMEOUT`, `PLAYBACK_FAILED`, `CLOSING`, and transport
errors, plus `AMBIGUOUS_ASSET` when an asset ID prefix or name matches several assets.
Existing lower-level failures use `OPERATION_FAILED`; inspect the message.
Validation messages name the field and, for `requestId`, `sessionId` and `projectId`,
how to obtain a valid value; unknown fields list the fields the operation accepts.
Neither readiness nor successful compilation proves that a provider account works.

## Generative Studio

For editable music and sound effects, load the `generative` and
`local-workflow` guidance topics. These operations run locally. The
[worked example](../resources/skill/references/generative.md) goes from a short
pitch and rhythm recipe to a call and answer, then covers patch changes,
per-note motion, timing variations and cyclic automation.

1. Ask `local_catalog` for `topic` set to `patterns`, `synthesis` or `effects`.
   Omit the topic to include the full catalog and SoundFont presets.
2. Supply `projectId` and `document` to `arrangement_create`. Include patterns
   and a clip on a track for each phrase you want to hear. A pattern accepts
   either `generator` alone or explicit `length` and `notes`. The latter take
   precedence even if a generator remains attached. Reusing a recipe with
   a new ID keeps hand edits on the original.
3. Use `arrangement_get` with `patternId`, `noteOffset` and `noteLimit` for a
   page of notes. Set `summary:true` on a regular get, create, edit, render or
   job read to return counts in place of note arrays. Keep partial reads out
   of full replacement writes.
4. Try `arrangement_preview` with `expectedRevision` and an ordered list of edits.
   Use `transform` with `copyId`, then `clip` to place it. Use `notes` for complete
   note upserts and ID removals. A `shape` edit can start from a named patch,
   merge parameters or replace motion, partials or performance. Each `effect`,
   `clip` or `automation` edit replaces or appends one item by ID. Use
   `removeFromTrack` to delete one item. Keep an audition with
   `arrangement_keep_preview` or use `arrangement_edit` to write without a take.
5. Queue `arrangement_render` with a request ID. For a family of
   takes use an explicit seed and up to 16 variations. An arrangement with
   no seed-sensitive parts will repeat unchanged. Inspect `arrangement_job`
   and listen before recommending. Use `arrangement_export` for a portable
   package or a MIDI version with a limitations manifest.

## MIDI composition

`compose_midi` writes note data (positions and lengths in quarter-note beats, an optional General
MIDI program per track, or `drums` for the GM percussion kit) to a Standard MIDI File. It needs no
provider, key, or spend, and returns durable job IDs like the other generation operations. MIDI
clips report their musical duration, and playback renders them through the bundled General MIDI
bank. Copy the composing guidance from the `guidance` operation's `controls.midi` schema and the
three `midi-*`/`music-craft` documents. `audio_listen` accepts a MIDI clip and returns the clip
rendered through the bank as mono WAV — an observation of that render rather than a performance,
and meaningful only for a calling model that receives audio. Revising means sending a complete new
composition with `parentId`; existing clips are never modified. Finish by arranging the comparison
board with `set_playground` like any other sound.

## Listening and revisions

These local operations share the editor, library and review data. Specify
`projectId` on each call. The CLI returns a WAV file with `--media-out` or base64 in `media`. Check that the host actually passes
it to the model. A successful operation alone is no listening evidence.

- `search_assets` with `compact:true` returns `items`, `total`, `nextOffset`
  and up to four matching moments per asset. Use `offset`, `limit` (1–100),
  `query`, `kind`, `minSeconds`, `maxSeconds`, `parentId`, `role`, `review`,
  `tags`, `origin` or `observationsOnly`. Unpaged external calls without
  compact mode retain the full-record array. Use `inspect_asset` for provenance.
- `audio_listen` takes `id` and `input`. Choose a window with
  `startSeconds`, `endSeconds` and optional `fadeInMs`/`fadeOutMs`, a saved
  note with `reviewId` and `annotationId`, a `loopSeam` or `savedLoop:true`.
  Select `channel` mono, left or right. Check the actual frames, sample rate
  and hashes. A point includes up to a second of context on each side.
- `audio_compare` takes two or three regions in `items`. Here is a complete
  recipe after substituting your project and asset IDs.

```json
{
  "projectId": "<project>",
  "items": [
    {"assetId": "<first>", "startSeconds": 1, "endSeconds": 4.5},
    {"assetId": "<second>", "startSeconds": 1, "endSeconds": 4.5}
  ],
  "gapMs": 400,
  "levels": "match-window-rms",
  "aligned": true
}
```

The result includes a 7.4 s mono WAV and timeline. `labels:"blind"` shuffles
once. Replay with just projectId and comparisonId, adding `reveal:true` to
retrieve the mapping or `originalLevels:true` to remove matching and item
gains. Use `metadataOnly:true` for a human-only review. A scene adds
`mode:"scene"`, up to 32 trigger times in `triggers` and an optional
`background` with assetId, startSeconds and gainDb. Per-item loopStart and
loopEnd in source seconds insert two wraps before release. Each source is
bounded by 30 seconds and about 3 MiB PCM. The full comparison including gaps
and repeats is at most 30 seconds at 48 kHz. Split long pieces by passage.

Put the returned `comparisonId` on the cue with its `question` and optional
`recommendation`. Include the assets as candidates or a reference. Two
regions of one asset use one candidate. Use `review_annotate` with projectId,
reviewId, expectedRevision, cueKey, text and atSeconds on the combined timeline.
Optionally add endSeconds, kind (comment, observation, change, tie or resolve),
replyTo, model, transport, uncertainty and proposedChange. At 4.60 s in the
example the note maps to 1.70 s in B. For overlapping triggers specify
`layer` as a zero-based trigger index or `"mix"`. Replay a mix note with
`audio_compare`. Saved cue replay uses projectId, reviewId, cueKey and
revision. Annotation saves advance the board revision and appear in review_wait.

For an editable revision use `arrangement_preview` with projectId,
arrangementId, expectedRevision, optional edits, solo or mute arrays of track
IDs and input (one mix, optional seed, section or beat range, at most 30 s
including tail). `arrangement_keep_preview` takes the same scope and revision
plus previewId. It commits that document and the exact stereo bytes, including
any diagnostic switches. Only six previews are cached in memory. Recheck the
intended switches and render region before keeping.

## Audition and export

`review_create` stores `{title,cues}` for a project and opens the new sheet in the
Playground by default, selecting its project without autoplay. Pass `open:false`
to prepare a draft, then call `review_open` when it is ready. The returned review
includes `ui.status`: `opened`, `skipped`, or `failed`. A failed open also includes
`ui.code` and `ui.message`; the review is already saved, so retry `review_open`
with its returned ID instead of creating another sheet. Updates do not navigate.
Each ordered cue has a stable
filename-safe key, label, brief, candidates, optional current reference, notes,
preview gains and optional comparison fields. A decision
is `unreviewed`, `selected` with a candidate ID, or `rejected` with no selected ID.
These are separate from an asset's general library review. Each saved revision is
retained; current decision and notes attribution survives unrelated board edits.
`review_update` requires `expectedRevision`; `review_get`, `review_history`, and
`review_wait` retrieve feedback without erasing another person's edit.
In the UI, selecting a candidate, rejecting all, or marking a cue unreviewed saves
the current draft immediately, including pending notes and other edits. Save review
also saves edits independently of a decision. Failed saves retain the draft and
surface revision conflicts for reconciliation.

`review_open` never autoplays. CLI operations have no playback start
or stop controls. Users click Play/Pause and Stop in a review card; Loop is an
optional user checkbox, off on opening a review, that changes live. A looped loop
render plays its intro once, then repeats its recorded loop region. A single WebAudio
source plays the clip, with no timed retrigger scheduler or overlapping repeats.
`playback_status` reports `playing`, `paused`, `stopped` or `error`. View, session/project/review
changes, visibility loss, native hide/minimize, and explicit stop end playback.
Playback status is renderer state, never evidence of hearing or approval. Model
listening requires an audio-capable harness; the human's audition remains separate.

To allow a set of variations on one cue, include `selectedAssetIds: []`
when creating it. `review_choose` takes projectId, reviewId, expectedRevision,
cueKey and the ordered assetIds. Each ID must belong to the cue. The first
pick stays available as selectedAssetId. An empty set clears a choice.
Set rejectAll with an empty set to reject the cue. Saved feedback is
preserved and agent picks carry agent attribution.

**Workshop → Delivery** and the `delivery_*` operations accept a list of
assets, a review revision with optional cue keys or a completed job.
Use `delivery_plan` before `delivery_export`. Wait for the job and use its
ID with `delivery_verify`. See [delivery examples](../resources/skill/references/workshop.md#deliver-sounds)
for profiles, reuse and audio sprites.

The asset inspector offers original, PCM WAV, and Ogg Vorbis export. Cue packs export
selected candidates under stable cue-key filenames. A set of two or more
adds numbered suffixes such as `Step_01` and `Step_02`. Destinations must be absolute;
missing parent folders are created. A cue pack directory must be new; a single-asset
export refuses an existing file unless `overwrite: true`, which writes temporary files
and renames them over the file and its sidecar (never over a directory). The native
save dialog passes `overwrite` after the OS confirms replacing. Originals are hash checked. WAV is 16-bit PCM; Vorbis uses `oggQuality` 0–10 (oggenc `-q` scale, default 5; the app offers a quality menu),
libvorbis 1.3.7 and libogg 1.3.6. Conversion retains sample rate and channel count,
clips float values outside full scale for PCM16, and never applies preview gain.
Vorbis conversions write LOOPSTART and LOOPLENGTH for saved loops.
These conversions have a 64 MiB source limit and a 192 MiB decoded limit. Vorbis currently
supports mono/stereo, 8–192 kHz; other channel counts can use original or WAV.

Individual exports include a JSON sidecar with source record, ancestry, original
and exported hashes, prompt/settings and conversion details; loop renders and assets
with a `loopPoint` add `loop` (frames when decoded, start/end and intro seconds, its source, whether a WAV `smpl` chunk carries the points, and Godot
import guidance). Packs include
`manifest.json`, the saved review with unresolved/rejected cues and notes, and all
selected-file records. A failed pack leaves `incomplete.json` and reports
`EXPORT_INCOMPLETE`; integrate only complete packs. Original audio and its provenance
remain in SfxChat. Imported media has only the provenance actually supplied/known;
software licenses do not establish media rights.

## Guidance

`resources/skill/references` is the maintained source for the installed CLI skill. Builds embed that text in the app and CLI and package complete
references with a SHA-256 version file. `sfxchat guidance` returns the current hash,
all documents, configured provider IDs/models/readiness, and supported control
schemas. No keys or OAuth tokens are returned. The skill instructs agents to compare
its snapshot hash and retrieve the current documents when versions differ, then
load guidance for the provider actually used, including overrides.

See [Chimera migration](chimera-integration.md), [encoder/runtime provenance](research/agent-runtime.md),
[architecture](architecture.md), and [verification evidence](verification.md).

Reviews and the regular Playground are project-scoped and shared across conversations.
Review operations, export_review and set_playground need no sessionId; project-scoped
operations ignore one that belongs to the same project. Session attribution is optional for production.
With no session ID, job queries cover the project. Requests that omit it
reuse their initial session on replay, even after the user starts a new one.
`session_delete` permanently removes a session's archived messages and job history while
retaining project audio, reviews and Playground. `project_delete` removes its workspace
records, including reviews/history and library records. Original media files remain on
disk. Use deletion only on explicit user intent; active work must finish first.
