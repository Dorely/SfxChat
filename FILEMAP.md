# SfxChat file map

The desktop and local agent workbench ship for Windows and Linux. Platform and provider evidence
is recorded in [verification](docs/verification.md).

## Sound workshop

| Path | Ownership |
| --- | --- |
| [src/shared/location.ts](src/shared/location.ts), [src/main/destination.ts](src/main/destination.ts) | Workshop selection, revision and range resolution for navigation. |
| [src/renderer/WorkshopNavigation.tsx](src/renderer/WorkshopNavigation.tsx) | Editor focus reports, draft protection and pinned handoffs. |
| [src/shared/recipe.ts](src/shared/recipe.ts), [src/renderer/Recipes.tsx](src/renderer/Recipes.tsx) | Recipe operations, inventory and editable transfer UI with historical asset details. |
| [src/main/recipes.ts](src/main/recipes.ts), [recipe-pack.ts](src/main/recipe-pack.ts) | Collect revisions and materials, validate manifests, export and inspect recipes. |
| [src/main/recipe-links.ts](src/main/recipe-links.ts), [recipe-import.ts](src/main/recipe-import.ts) | Typed dependency traversal, verified material staging, fresh project IDs and transactional registration. |
| [src/shared/delivery.ts](src/shared/delivery.ts), [src/renderer/Delivery.tsx](src/renderer/Delivery.tsx) | Export contracts, starter profiles, plan, write, reuse and verify controls. |
| [src/main/delivery.ts](src/main/delivery.ts), [delivery-plan.ts](src/main/delivery-plan.ts) | Ordered review, job and asset selections, filenames, provenance, reuse and receipts. |
| [src/main/delivery-render.ts](src/main/delivery-render.ts), [encode.ts](src/main/encode.ts) | Offline conversion, sprite frames, RIFF labels and loops, Vorbis, FLAC and AAC. |
| [src/main/pack-files.ts](src/main/pack-files.ts) | New folders, relative member checks and SHA-256 receipts. |
| [src/shared/families.ts](src/shared/families.ts), [context.ts](src/shared/context.ts) | Variation, technical check and listening scenario contracts. |
| [src/main/families.ts](src/main/families.ts), [takes.ts](src/main/takes.ts) | Family planning, pinned revisions, per-slot sampling and batch renders. |
| [src/main/quality.ts](src/main/quality.ts), [simulate.ts](src/main/simulate.ts) | Signal measurements, near-duplicate comparison and voice-limited mix simulation. |
| [src/renderer/Families.tsx](src/renderer/Families.tsx), [AuditionSets.tsx](src/renderer/AuditionSets.tsx), [AssetSet.tsx](src/renderer/AssetSet.tsx) | Variation planning, ordered sets, technical reports, listening scenarios and review creation. |
| [src/shared/treatment.ts](src/shared/treatment.ts) | Restoration, spectral processing, grain and spatial parameter contracts. |
| [src/main/repair.ts](src/main/repair.ts), [transform.ts](src/main/transform.ts) | Time-domain repairs, spectral masks, noise profiles and cross-synthesis. |
| [src/main/grains.ts](src/main/grains.ts) | Seeded grain processor and modulated granular voice. |
| [src/main/spatial.ts](src/main/spatial.ts), [convolution.ts](src/main/convolution.ts) | Movement, stereo, reflections, delays, modulation, convolution and reverb. |
| [src/main/pcm.ts](src/main/pcm.ts) | Integer PCM WAV encoding, optional seeded dither and RIFF padding. |
| [src/shared/procedural.ts](src/shared/procedural.ts), [procedural-templates.ts](src/shared/procedural-templates.ts) | Source, gesture and modulation schemas and editable procedural starters. |
| [src/main/events.ts](src/main/events.ts), [movement.ts](src/main/movement.ts) | Finite gesture scheduling and control-rate modulation graph. |
| [src/main/synth.ts](src/main/synth.ts), [physical.ts](src/main/physical.ts) | Oscillator stacks, partials, operator networks, wavetables, engine and physical models. |
| [src/shared/design.ts](src/shared/design.ts), [design-edit.ts](src/shared/design-edit.ts), [design-templates.ts](src/shared/design-templates.ts) | Layer, bus and macro schemas, path edits, controls and starter designs. |
| [src/main/designs.ts](src/main/designs.ts), [design-plan.ts](src/main/design-plan.ts) | Pinned dependencies, event planning, previews, stems and layer freezing. |
| [src/main/design-mix.ts](src/main/design-mix.ts), [voice.ts](src/main/voice.ts) | Voice generation, placement, automation, routing and mixing in the offline worker. |
| [src/renderer/Designer.tsx](src/renderer/Designer.tsx), [DesignTimeline.tsx](src/renderer/DesignTimeline.tsx), [DesignStrip.tsx](src/renderer/DesignStrip.tsx) | Manual design, timeline, routing, processing and performance. |
| [src/shared/processing.ts](src/shared/processing.ts), [src/main/processing.ts](src/main/processing.ts) | Typed chains, starters, level comparisons and immutable batch outputs. |
| [src/main/offline.ts](src/main/offline.ts), [offline-worker.ts](src/main/offline-worker.ts), [preview.ts](src/main/preview.ts) | Bounded material bank, cancellable offline worker and short listening copies. |
| [src/main/process-sound.ts](src/main/process-sound.ts), [processing-utils.ts](src/main/processing-utils.ts), [edits.ts](src/main/edits.ts) | Chain execution, levels, curves, transport, channels and splicing. |
| [src/main/spectral.ts](src/main/spectral.ts), [dynamics.ts](src/main/dynamics.ts), [color.ts](src/main/color.ts) | Phase vocoder, EQ, dynamics, distortion and modulation. |
| [src/renderer/Process.tsx](src/renderer/Process.tsx), [ChainEditor.tsx](src/renderer/ChainEditor.tsx), [WorkshopEditor.tsx](src/renderer/WorkshopEditor.tsx) | Presets, ordered chains, source selection, schema fields and structured editing. |
| [src/shared/documents.ts](src/shared/documents.ts), [src/main/documents.ts](src/main/documents.ts) | Project documents with immutable revisions, headings, archive and restore. |
| [src/shared/discovery.ts](src/shared/discovery.ts), [src/main/discovery.ts](src/main/discovery.ts), [measure.ts](src/main/measure.ts) | Technical source maps, acoustic ranking and time-mapped audition reels. |
| [src/shared/samples.ts](src/shared/samples.ts), [src/main/sampling.ts](src/main/sampling.ts) | Sample and pool operations, Studio instrument creation and consolidation. |
| [src/main/wave.ts](src/main/wave.ts), [regions.ts](src/main/regions.ts), [pools.ts](src/main/pools.ts), [vault.ts](src/main/vault.ts) | PCM transforms, slicing and sample rendering, seeded pool cursors, portable local audio packs. |
| [src/renderer/Samples.tsx](src/renderer/Samples.tsx), [Pools.tsx](src/renderer/Pools.tsx), [WorkshopControls.tsx](src/renderer/WorkshopControls.tsx) | Waveform, cuts, sample and pool editors, vault, history, shared preview and form controls. |
| [src/shared/workshop.ts](src/shared/workshop.ts), [src/main/workshop.ts](src/main/workshop.ts) | Durable local jobs, cancellation and progress. |
| [src/shared/acquisition.ts](src/shared/acquisition.ts) | Import, source attribution, recording and brief schemas. |
| [src/main/sources.ts](src/main/sources.ts) | Stage files and direct public media, folder batches, local codec and verified copies. |
| [src/main/recordings.ts](src/main/recordings.ts) | Brief revisions, private WAV capture, previews and take registration. |
| [src/renderer/Workshop.tsx](src/renderer/Workshop.tsx), [workshop.css](src/renderer/workshop.css) | Workshop navigation, import, attribution and local job status. |
| [src/renderer/Recorder.tsx](src/renderer/Recorder.tsx), [capture.ts](src/renderer/capture.ts), [recording-worklet.ts](src/renderer/recording-worklet.ts) | Brief editor, microphone controls, pre-roll, level display and PCM blocks. |
| [resources/skill/references/workshop.md](resources/skill/references/workshop.md) | Agent workflow for local media and recording handoff. |
| [third-party/ffmpeg](third-party/ffmpeg) | FFmpeg 9.1 source archive, signature, license and MinGW notices, rebuild script and two pinned x64 binaries. |

## Local workstation additions

| File | Responsibility |
| --- | --- |
| [src/shared/arrangement.ts](src/shared/arrangement.ts) | Arrangement, source, parameter and patch contracts; validation and tempo conversion. |
| [src/shared/arrangement-operations.ts](src/shared/arrangement-operations.ts) | Shared discovery/edit/preview/keep/render schemas and musical transformations. |
| [src/shared/pattern-generator.ts](src/shared/pattern-generator.ts) | Phrase recipes, pitch order, voice leading, rhythm masks and editable note generation. |
| [src/shared/performance.ts](src/shared/performance.ts) | Seeded onset choices and shared clip expansion for audio and MIDI export. |
| [src/shared/modulation.ts](src/shared/modulation.ts) | Additive partials, motion route constraints and per-note control signals. |
| [src/shared/sound-engine.ts](src/shared/sound-engine.ts), [soundfont-engine.ts](src/shared/soundfont-engine.ts) | Shared block scheduling, instruments/effects and WASM SoundFont lifecycle. |
| [src/main/arrangements.ts](src/main/arrangements.ts) | Schema-v6 document/history/job ownership, temporary revision previews and keep, pinned dependencies, packages and MIDI export. |
| [src/main/arrangement-render-worker.ts](src/main/arrangement-render-worker.ts) | Offline streaming mix/stem/variation rendering and encoded-file diagnostics. |
| [src/main/wav-reader.ts](src/main/wav-reader.ts) | Bounded WAV range decoding and streaming full-length analysis. |
| [src/renderer/ArrangementStudio.tsx](src/renderer/ArrangementStudio.tsx), [arrangement.css](src/renderer/arrangement.css) | Manual arrangement, note/drum, instrument, mixer, automation, revision and export editors. |
| [src/renderer/PatternDesigner.tsx](src/renderer/PatternDesigner.tsx), [MotionEditor.tsx](src/renderer/MotionEditor.tsx), [StudioNumber.tsx](src/renderer/StudioNumber.tsx) | Interactive phrase sketches, transformations, performance, timbre, curves and shared numeric inputs. |
| [src/renderer/arrangement-player.ts](src/renderer/arrangement-player.ts), [arrangement-worker.ts](src/renderer/arrangement-worker.ts), [arrangement-worklet.ts](src/renderer/arrangement-worklet.ts) | User-controlled worker/worklet transport and shared-core live rendering. |
| [docs/research/local-dsp.md](docs/research/local-dsp.md) | DSP sources, algorithm limits and licensing boundaries. |
| [resources/skill/references/generative.md](resources/skill/references/generative.md) | Agent recipes for generating, transforming, performing and shaping music and effects. |
| [docs/workstation-trials.md](docs/workstation-trials.md) | Actual MCP creative trials, preservation evidence, exported candidate inventory and pending listening decisions. |
| [third-party/wasm-synthesis](third-party/wasm-synthesis/README.md) | Pinned WASM engine sources, hashes, licenses and rebuild directions. |
| [resources/skill/references/arranging.md](resources/skill/references/arranging.md), [synthesis.md](resources/skill/references/synthesis.md), [mixing.md](resources/skill/references/mixing.md), [sound-design.md](resources/skill/references/sound-design.md), [local-workflow.md](resources/skill/references/local-workflow.md) | General musical/sound-design guidance and local operation workflow, routed by the canonical guidance manifest. |

## Root

| File | Responsibility |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Durable agent workflow, delegation, security, documentation, and verification practices. |
| [VISION.md](VISION.md) | Product intent for external agents, audio production, review, and libraries. |
| [README.md](README.md) | Current status and entry point for the next development session. |
| [LICENSE](LICENSE) | MIT license for SfxChat. |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Dependency, vendored-skill, and audio-license notices. |
| [FILEMAP.md](FILEMAP.md) | This map of actual project files. |
| [.gitignore](.gitignore) | Excludes credentials, local data, generated media, dependencies, build artifacts, and local agent state. |
| [.gitattributes](.gitattributes) | LF conventions for authored text and byte-preserving vendored skill handling. |
| [.github/FUNDING.yml](.github/FUNDING.yml) | GitHub Sponsor-button configuration for the Buy Me a Coffee page. |
| [.vscode/launch.json](.vscode/launch.json) | VS Code F5 launch configuration for source-mapped Electron main and renderer debugging. |

## Documentation and API knowledge

| File | Responsibility |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | Implemented runtime ownership, persistence, providers, and recovery. |
| [docs/verification.md](docs/verification.md) | Dated manual, live, and build evidence with explicit gaps. |
| [docs/implementation-plan.md](docs/implementation-plan.md) | Accepted v0.1 scope, delivery sequence, and verification requirements. |
| [docs/roadmap.md](docs/roadmap.md) | Accepted music and sound-tool phases, UI principles, and verification approach. |
| [docs/listening-workflow.md](docs/listening-workflow.md) | Listening design, rationale, examples, shipping scope and acceptance checks. |
| [docs/sources.md](docs/sources.md) | Source locations, revision/date/hash provenance, copy policy, and original documentation links. |
| [docs/research/agentic-audio-editing.md](docs/research/agentic-audio-editing.md) | Dated primary-source research, timing/representation limitations, and trimming design decisions. |
| [docs/research/audio-decoding.md](docs/research/audio-decoding.md) | Pinned MP3 decoder behavior, source revisions, licenses, and rebuild materials. |
| [docs/research/chat-context.md](docs/research/chat-context.md) | Codex default-context evidence, tokenizer provenance, and estimate limitations. |
| [docs/research/midi.md](docs/research/midi.md) | Pinned FluidSynth/gcem/SoundFont provenance, GM bank licensing and sample caveat, build recipe, and build-spike evidence. |
| [docs/research/music-composition.md](docs/research/music-composition.md) | Sources and limits for the composing guidance shipped as runtime prompt and skill references. |
| [third-party/](third-party/) | Decoder attribution, LGPL text, and corresponding upstream source/build archives shipped with the app. |
| [third-party/synthesis/](third-party/synthesis/) | Pinned FluidSynth 2.6.1 and gcem archives with hashes and LGPL/Apache license texts for offline MIDI rendering. |
| [resources/soundfonts/](resources/soundfonts/) | Bundled GeneralUser GS General MIDI bank and its license, packaged as an app resource for playback and export. |
| [resources/icon.svg](resources/icon.svg), [icon-small.svg](resources/icon-small.svg) | App icon masters: full design, and a simplified pixel-grid version for 16-24 px. |
| [resources/icon.ico](resources/icon.ico), [icon.png](resources/icon.png) | Icon rasters rendered from the masters (ICO 16-256 px with the small master at 16-24 px; 512 px PNG) for the window, installer, and packaged resources. |
| [docs/knowledge/README.md](docs/knowledge/README.md) | API bundle navigation, historical-status caveats, and research boundaries. |
| [docs/knowledge/elevenlabs.md](docs/knowledge/elevenlabs.md) | Dated official SFX prompting review, endpoint/app control mapping, revision examples, source discrepancies, and evidence limits. |
| [docs/knowledge/elevenlabs-music.md](docs/knowledge/elevenlabs-music.md) | Dated official Music endpoint review, request mapping, limits, prompt-suggestion errors, prompting synthesis, and evidence limits. |
| [docs/knowledge/gemini-lyria.md](docs/knowledge/gemini-lyria.md) | Dated Lyria/Interactions review, model table, response parsing, limitations, and prompting synthesis. |
| [docs/knowledge/voice-generation.md](docs/knowledge/voice-generation.md) | Dated TTS source/control coverage, endpoint mapping, bounds, evidence and budget. |
| [docs/knowledge/gemini-audio.md](docs/knowledge/gemini-audio.md) | Inherited audio-input, response, usage, and calibration lessons. |

## Repository-local skills

| File | Responsibility |
| --- | --- |
| [.agents/skills/elevenlabs-sound-effects/SKILL.md](.agents/skills/elevenlabs-sound-effects/SKILL.md) | Exact copy of the installed ElevenLabs sound-effects skill; frontmatter name is `sound-effects`. |
| [.agents/skills/elevenlabs-sound-effects/references/installation.md](.agents/skills/elevenlabs-sound-effects/references/installation.md) | Exact upstream CLI/SDK installation and authentication examples; no packages are installed by this copy. |
| [.agents/skills/elevenlabs-sound-effects/LICENSE](.agents/skills/elevenlabs-sound-effects/LICENSE) | Original ElevenLabs MIT license for the copied skill material. |
| [.agents/skills/elevenlabs-music/SKILL.md](.agents/skills/elevenlabs-music/SKILL.md) | Exact upstream ElevenLabs music skill snapshot; frontmatter name is `music`. |
| [.agents/skills/elevenlabs-music/references/api_reference.md](.agents/skills/elevenlabs-music/references/api_reference.md), [installation.md](.agents/skills/elevenlabs-music/references/installation.md) | Exact upstream Music endpoint parameters and SDK installation examples. |
| [.agents/skills/elevenlabs-music/LICENSE](.agents/skills/elevenlabs-music/LICENSE) | Original ElevenLabs MIT license for the copied music skill material. |

## Application foundation

| File | Responsibility |
| --- | --- |
| [package.json](package.json), [package-lock.json](package-lock.json) | Pinned runtime/development dependencies and build/package commands. |
| [tsconfig.json](tsconfig.json) | Strict TypeScript configuration. |
| [electron.vite.config.ts](electron.vite.config.ts), [electron-builder.yml](electron-builder.yml) | Desktop builds, live/offline audio worker build ownership and dev serving, and unsigned Windows NSIS and Linux AppImage/deb packaging. |
| [scripts/dev-browser.mjs](scripts/dev-browser.mjs) | Launches the real Electron owner without a window and requests graceful browser-host shutdown. |
| [src/main/browser-host.ts](src/main/browser-host.ts) | Loopback-only development renderer/RPC/SSE/media transport with origin validation. |
| [src/shared/api.ts](src/shared/api.ts) | Fixed capability factory shared by isolated preload and browser transport. |
| [src/renderer/browser-api.ts](src/renderer/browser-api.ts) | Same-origin browser calls, byte restoration, change/UI events, and host-path file dialogs. |
| [src/shared/types.ts](src/shared/types.ts) | Renderer/preload/application operation, project, and snapshot contracts. |
| [src/shared/elevenlabs-models.ts](src/shared/elevenlabs-models.ts) | `latest` model sentinel, version-based recency ordering, and reviewed ElevenLabs sound/music model notes. |
| [src/shared/voice-models.ts](src/shared/voice-models.ts) | Reviewed TTS profiles/controls, Gemini catalog/voices, defaults, conservative future-model guidance and admission guards. |
| [src/shared/provider-identities.ts](src/shared/provider-identities.ts) | Shared official Gemini host recognition for credential routing. |
| [src/main/provider-keys.ts](src/main/provider-keys.ts) | Serialized shared vendor credentials and safe legacy consolidation/conflict selection. |
| [src/main/voice-registry.ts](src/main/voice-registry.ts) | Independent saved model/default voice and active vendor. |
| [src/main/providers/voice.ts](src/main/providers/voice.ts) | Bounded REST TTS, voice discovery, cached authenticated ElevenLabs model discovery and target validation, original bytes/provenance. |
| [src/renderer/VoiceControls.tsx](src/renderer/VoiceControls.tsx) | Shared live-model refresh/picker, model guidance/controls, voice discovery and Playground voice form. |
| [src/renderer/ProviderSettings.tsx](src/renderer/ProviderSettings.tsx) | Vendor key entry, encrypted-key conflict selection, and voice defaults. |
| [src/shared/music-models.ts](src/shared/music-models.ts) | Music provider presets, reviewed model catalogs, and app-side duration bounds. |
| [src/main/music-registry.ts](src/main/music-registry.ts) | Music model target registry and active/override resolution through shared vendor keys. |
| [src/main/store.ts](src/main/store.ts) | SQLite schema v9 migrations, project reviews/shared Playground, lifecycle locks/history, workspace deletion and request replay, FTS5, assets, job sessions, and recovery. |
| [src/main/media.ts](src/main/media.ts) | Original storage, import, integrity checks, PCM16 conversion, serialized editing/analysis, bounded decoded cache, streamed/decoded frame sources, and cached musical features for analysis, loop search, and seam renders. |
| [src/shared/listening.ts](src/shared/listening.ts) | Comparison recipes, timelines, annotation and media contracts. |
| [src/main/listening.ts](src/main/listening.ts) | Bounded audition, scene mixing, comparison replay and source mapping for notes. |
| [src/main/audio.ts](src/main/audio.ts) | Bounded MP3/WAV decode, timestamped amplitude windows, energy event detection, loop-seam probing, exact sample-frame trims, loop crossfades, fades, mono WAV clip rendering, and float32 WAV rendering. |
| [src/main/png.ts](src/main/png.ts) | Minimal 8-bit RGB PNG encoder over Node zlib (filter 0 scanlines, hand-rolled CRC32 and chunks). |
| [src/main/spectrogram.ts](src/main/spectrogram.ts) | STFT spectrogram rendering over the shared DSP: full-scale-dB scaling, colormap, time/frequency grid, and exact mapping. |
| [src/main/dsp.ts](src/main/dsp.ts) | Shared DSP: frame sources, radix-2 FFT, Hann window, RBJ biquads, BS.1770 K-weighting, Butterworth low-pass, and Pearson correlation. |
| [src/main/music-analysis.ts](src/main/music-analysis.ts) | Whole-file musical features: onset envelope, chroma, band energies, tempo, beat grid, bar phase, key, and BS.1770 loudness estimates with confidences. |
| [src/main/loop-finder.ts](src/main/loop-finder.ts) | Music (whole-bar) and texture loop-candidate ranking, sample-level seam alignment, crossfade recommendations, and exact loop-seam renders. |
| [src/shared/midi.ts](src/shared/midi.ts) | Beat-based MIDI note model, bounds, General MIDI instrument/drum names, and duration/summary helpers. |
| [src/main/midi.ts](src/main/midi.ts) | Standard MIDI File writer and parser plus clip duration for the MIDI creator. |
| [src/main/soundfont.ts](src/main/soundfont.ts) | SoundFont bank resolution, SF2 preset enumeration, and cached bank identity for MIDI playback. |
| [src/main/midi-render.ts](src/main/midi-render.ts) | Serialized helper-backed MIDI-to-audio rendering with a bounded on-disk cache. |
| [src/main/validation.ts](src/main/validation.ts) | Runtime validation of privileged operations and generation inputs. |
| [src/main/service.ts](src/main/service.ts) | Shared library operations, project-scoped snapshots, sequential generation jobs and editing. |
| [src/main/diagnostics.ts](src/main/diagnostics.ts) | Rotating local JSONL records, diagnostic references, and credential redaction. |
| [src/main/providers/errors.ts](src/main/providers/errors.ts) | Bounded provider error parsing, request IDs, readable failures, and safe diagnostic fields. |
| [src/main/index.ts](src/main/index.ts) | Electron lifecycle, validated IPC, media protocol, provider wiring, and native dialogs. |
| [src/preload/index.ts](src/preload/index.ts) | Isolated renderer bridge with fixed operations and change notifications. |
| [src/main/providers/elevenlabs.ts](src/main/providers/elevenlabs.ts) | Validated SFX requests on an exact per-call model, exact returned bytes, and response provenance. |
| [src/main/providers/elevenlabs-models.ts](src/main/providers/elevenlabs-models.ts) | Cached sound/music model discovery from the public ElevenLabs API schema, latest resolution, and model-refusal detection. |
| [src/main/providers/elevenlabs-music.ts](src/main/providers/elevenlabs-music.ts) | Validated Music requests, length/instrumental mapping, `song-id` provenance, and returned formats. |
| [src/main/providers/gemini-music.ts](src/main/providers/gemini-music.ts) | Lyria prompt composition, Interactions requests with `store:false`, step/lyrics parsing, and fixed-length guards. |
| [src/main/providers/secrets.ts](src/main/providers/secrets.ts) | Atomic encrypted credential storage using injected OS protection and store-safe secret names. |
| [src/renderer/index.html](src/renderer/index.html), [src/renderer/main.tsx](src/renderer/main.tsx) | Renderer entrypoint and content security policy; applies the stored theme before first render. |
| [src/renderer/themes.css](src/renderer/themes.css), [src/renderer/theme.ts](src/renderer/theme.ts) | Theme color tokens (Studio, Midnight, Ember, Daylight) and the per-device theme preference. |
| [src/renderer/App.tsx](src/renderer/App.tsx), [src/renderer/styles.css](src/renderer/styles.css) | Project switcher, project/session deletion confirmations, theme picker, session renaming, effects, music, and voice libraries, Playground generation, audition, inspector, two-pane settings, and token-based styling. |
| [src/renderer/Icon.tsx](src/renderer/Icon.tsx) | Shared inline SVG icon set drawn for this project, replacing font glyph icons. |
| [src/renderer/TrimEditor.tsx](src/renderer/TrimEditor.tsx) | Trim/Loop editor: waveform selection, fine-window zoom, fades, spectrogram panel, tempo/key/loudness chips, bar grid, loop-candidate search and brackets, seam preview, exact rendered preview, and derived-asset saving. |
| [src/renderer/MidiStudio.tsx](src/renderer/MidiStudio.tsx) | MIDI workspace: clip rail, track lanes with sticky headers and key gutters on a shared ruler, note editing and keyboard nudging, transport with playhead audition, and derivative saving. |

## Agent workbench

| File | Responsibility |
| --- | --- |
| [docs/agent-workbench.md](docs/agent-workbench.md) | CLI operations, scopes, installation, review/export contracts and limits. |
| [docs/chimera-integration.md](docs/chimera-integration.md) | Migration recipe for Chimera's raw API and HTML audition workflow; no sibling edits. |
| [docs/research/agent-runtime.md](docs/research/agent-runtime.md) | Pinned runtime/encoder rebuild, official sources and guidance extraction provenance. |
| [src/cli/index.ts](src/cli/index.ts) | JSON CLI, on-demand desktop startup, authenticated client, focused discovery and file previews, and the `watch-review` JSON-lines stream. |
| [src/main/operations.ts](src/main/operations.ts) | Shared schemas/dispatch, compact asset and moment search, project scopes, deletion, validation, and default cue-sheet presentation with separate save/UI outcomes. |
| [src/main/bridge.ts](src/main/bridge.ts) | Private named-pipe endpoint, authenticated framing and protected discovery. |
| [src/main/ui-port.ts](src/main/ui-port.ts) | Explicit renderer commands, acknowledgment, visibility stop and actual playback status. |
| [src/main/exporter.ts](src/main/exporter.ts) | Integrity-checked original/WAV/Vorbis exports, cue packs, provenance and incomplete manifests. |
| [src/shared/workbench.ts](src/shared/workbench.ts) | Review, revision attribution, playback, installation and error contracts. |
| [src/shared/guidance.ts](src/shared/guidance.ts) | Canonical packaged guidance imports shared by app and CLI. |
| [src/shared/install.ts](src/shared/install.ts) | Project/user/custom Codex and Claude skill installation with conflict/backups. |
| [src/shared/native.ts](src/shared/native.ts) | Narrow bounded helper transport for Windows DPAPI and directory ACL operations. |
| [src/shared/platform.ts](src/shared/platform.ts) | Windows/Linux executable names and the per-user profile location shared by app and CLI. |
| [src/renderer/AudioCard.tsx](src/renderer/AudioCard.tsx) | Shared sound-card frame, lazy cached waveforms, memoized MIDI roll, seekable waveform with playhead and loop-start marker, Play/Pause and Stop, time readout, and Loop/gain controls on the shared player for libraries, Playground, inspector and cue reviews. |
| [src/renderer/workbench.ts](src/renderer/workbench.ts) | Renderer operation client and error translation. |
| [src/renderer/Comparison.tsx](src/renderer/Comparison.tsx) | Comparison editor, one-shot audition, cue choices and timed feedback. |
| [src/renderer/ListeningActions.tsx](src/renderer/ListeningActions.tsx) | Selection tray, workspace selection reports, references and searchable moment playback. |
| [src/renderer/listening.css](src/renderer/listening.css) | Comparison, selection and note controls. |
| [src/renderer/ReviewPanel.tsx](src/renderer/ReviewPanel.tsx) | Cue-grouped cards, project-wide active/archive launcher, per-card playback subscriptions, lazy library pickers, Done/reopen, references, preview settings, immediate decision saves, notes/drafts, stale revisions and pack export. |
| [src/renderer/audition.ts](src/renderer/audition.ts) | Shared single-source WebAudio player for every card and preview: pause/resume, stop, seeking, live Loop over a loop render's recorded region and live gain, card-scoped subscriptions, cancellable loading and lifecycle reports. |
| [src/renderer/AgentSettings.tsx](src/renderer/AgentSettings.tsx) | Scoped integration installation, status and previews. |
| [resources/skill/SKILL.md](resources/skill/SKILL.md) | Installable workflow and required reference/version discovery instructions. |
| [resources/skill/references/design.md](resources/skill/references/design.md), [workflow.md](resources/skill/references/workflow.md) | Complete shared creative direction, music brief examples, scope, jobs, session naming, reviews and export. |
| [resources/skill/references/elevenlabs-sfx.md](resources/skill/references/elevenlabs-sfx.md) | Complete SFX prompting, controls, examples, constraints and revisions. |
| [resources/skill/references/elevenlabs-voice.md](resources/skill/references/elevenlabs-voice.md), [gemini-voice.md](resources/skill/references/gemini-voice.md) | Canonical voice selection, script/delivery/pronunciation guidance, examples, revisions and unsupported features. |
| [resources/skill/references/editing.md](resources/skill/references/editing.md) | Measurement/visual/listening evidence, exact trims, fades, seam probes and loops. |
| [resources/skill/references/elevenlabs-music.md](resources/skill/references/elevenlabs-music.md), [gemini-lyria.md](resources/skill/references/gemini-lyria.md) | Complete supported-provider music guidance, controls and examples. |
| [resources/skill/references/music-craft.md](resources/skill/references/music-craft.md), [midi-instruments.md](resources/skill/references/midi-instruments.md), [midi-workflow.md](resources/skill/references/midi-workflow.md) | Composing craft, arranging for the General MIDI bank, and the compose_midi workflow, bounds, and evidence limits. |
| [scripts/build-agent.mjs](scripts/build-agent.mjs) | CLI/runtime/skill packaging, pinned source verification (encoding and synthesis archives) and native helper build. |
| [scripts/release.mjs](scripts/release.mjs), [release-linux.sh](scripts/release-linux.sh) | Local release: builds the Windows installer on the host and the Linux packages in WSL from the pushed commit, then publishes GitHub release `v<version>` once. |
| [native/helper.cpp](native/helper.cpp), [native/CMakeLists.txt](native/CMakeLists.txt) | Bounded Vorbis encoder and decoder and offline FluidSynth MIDI rendering for Windows and Linux, plus Windows-only DPAPI/ACL/PATH, linked against pinned sources. |
| [installer/agent.nsh](installer/agent.nsh) | User command discovery installation/removal hooks. |
| [installer/deb-after-install.sh](installer/deb-after-install.sh), [deb-after-remove.sh](installer/deb-after-remove.sh) | Debian package scripts: `/usr/bin/sfxchat` CLI link, Chromium sandbox mode, and AppArmor profile. |
| [third-party/encoding/](third-party/encoding/) | Unmodified libogg/libvorbis source archives, SHA-256 manifests, official listings and BSD notices. |
| [third-party/node-LICENSE.txt](third-party/node-LICENSE.txt) | Pinned redistributed Node runtime and dependency license bundle. |
