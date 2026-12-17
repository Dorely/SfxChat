# Designing SfxChat for an agent that can listen

Design record, 2026-12-16. SfxChat 0.3 implements shared comparisons,
temporary Studio revisions, scenes and searchable listening notes.
The [agent guide](agent-workbench.md#listening-and-revisions) describes the
shipping interface. See [verification](verification.md) for exercised paths.

Historical design notes below include the former chat and MCP paths.
From 0.5, use the comparison tray and `workspace_selection` through the CLI.
Notes attach to saved comparisons. Existing cues retain
their history, and an agent creates a fresh round when needed. Passage planning,
diagnosis and deciding when to stop are agent guidance. Automatic similarity
indexing is deferred.

**Give the agent the first listen. Give the user the creative decision.** If I
ask for a heavy stone door, I want the agent to notice that it sounds like a
synthesizer, find the offending layer, and try a fix before handing me ten files.
When I do need to decide, put the two moments that matter under my cursor.

## What changed when I could hear the examples

I compared two projects from the [workstation trials](workstation-trials.md).
These are my impressions of specific excerpts. Neither review was edited.

**Basalt Gate.** The design calls for a stone door. In the first mix I hear a
rhythmic brushing sound. In the revision the rubbing recedes and two surprisingly
musical plunks stand out. Listening to the revised weight, friction and debris
tracks separately, I could follow the plunks back to **debris**. The patch uses
FM. Its two middle notes start at 1.70 and 3.25 seconds on the arrangement
timeline. Those times come from the score.

My first experiment would be to keep the revised movement and low impacts,
replace only those two pitched debris sounds with short irregular dry ticks, and
compare against the revision at the same level. If it still reads as brushing,
work on friction next. Turning up the bass or buying another whole door would
change several things before we know which one matters.

**Mozart K.525.** I requested the opening 7.5 seconds of each take over MCP,
listened in randomized order, then read the candidate labels. One version left
more air between the notes. That was the shaped performance. I knew from the
trial notes what types of performance existed, which limits this comparison.
I would present the opening with the question “Which phrasing feels more
alive?” and offer the full performances
behind it. I have no listening evidence about the rest of the piece.

**How to reproduce the observations.** The Basalt Gate project was absent from
the live project list. I used the existing local trial exports, verified the
two mixes and three stems against their SHA-256 sidecars, and listened to
24 kHz mono previews. Both mixes use seed 20261013, revisions 5 and 7. In the
1.00–4.50 s window I measured stereo RMS levels of −45.15 and −50.68 dBFS.
I listened again with the first excerpt attenuated by 5.54 dB. The taps
still stood out in the second. RMS matching here controls one variable and
does not guarantee equal perceived loudness. The Mozart clips arrived as
48 kHz mono WAVs, frames [0, 360000). This confirms audio delivery to this
external agent for these calls only. No paid generation or desktop playback
was used. The original trials and their historical evidence stay unchanged.

## Starting workflow before 0.3

Given an authorized batch, I can already do a first pass today.

1. Look up the reference with `search_assets` or `review_get`. Use
   `jobs_wait` for provider jobs or `arrangement_job` for a local render.
   Resolve the resulting assets and listen to the reference and short takes
   through `audio_listen`. For long files, pick windows deliberately.
2. Compare what I hear against the brief. Use `analyze_audio` for frame
   boundaries and `audio_listen` with `loopSeam` for a proposed wrap.
   For a local mix, listen to aligned stems where available. Recheck any
   changes by ear before recommending them.
3. Use `review_create` with `open: false` to prepare a small set, then
   `review_open` once. Explain my preference and leave the decision
   unreviewed. Read saved feedback with `review_get` or `review_wait`.

The friction is in moving between these steps. The agent asks for each clip
separately. The [cue schema](../src/shared/workbench.ts) identifies entire
assets. A timestamp in prose leaves the listener hunting for the moment I
heard. My first product change would remove that hunt.

## What the user sees

Keep the Playground review. Put one question and one compact comparison above
the existing cards. The user can also select two library items and choose
**Compare**. For the existing door takes, the proposed view would read like this.

```text
Stone door                                        1 of 3 cues
Which one sounds more like stone dragging?

   [ Play A ]   [ Play B ]   [ A then B ]   [ Stop ]
   Movement  1.00 – 4.50 s      [ Full sound ] [ Original levels ]
   ──────●────────────────●──────────       [ Comment here ]

   [ Keep A ]  [ Keep B ]  [ Neither ]  [ Ask for a change ]
   ▸ What the agent heard
   ▸ Other takes, sources and measurements
```

* **A then B** plays one prepared clip once. Short effects restart at contact
  with the same lead-in. For music, **Switch at playhead** keeps the same
  musical position for aligned versions. If alignment is unknown, restart the
  chosen excerpt. Offer the reference alongside either option. Keep Loop off.
* **Comment here** pins a point or range. “Keep this knock, lose the little
  bloop” sends the take, exact source positions and comment together. A click
  on the note reselects the passage. A separate Play action auditions it.
* **Ask for a change** records what to keep and what to change without
  forcing a rejection. A new round retains the previous favorite as a
  reference. **Keep** selects the underlying asset. **Neither** rejects the
  offered set. **Done** can still leave cues undecided.
* In blind mode hide identifying text, tags, prompts, recommendation and
  prior decisions until Reveal. Preserve label order across reloads. Keep
  choices accessible by keyboard. Show “Too close to call” as feedback
  without selecting or rejecting. Outside blind mode show a one-sentence
  recommendation with the tradeoff and a link to its evidence.
* In-app chat gets a playable comparison card linked to the saved cue. An
  external agent can return the same short audio where the host supports
  user-facing audio, plus the review ID and a way to open it. If the host
  only passes audio to the model, open the saved board through `review_open`.
  Never assume tool audio appeared in the user's chat. Opening stays silent.

## Functions I would use

### 1. Hear exactly what I am about to show you

Introduce one reusable **comparison**. It is a recipe for listening to
existing material. An agent can audition it before deciding to put it on a
board. A user can build the same recipe from waveform selections.

| Proposed change | Agent use | Manual path |
| --- | --- | --- |
| Extend `audio_listen` | Request a source window, a saved selection, a proposed trim with fades, or a saved loop wrap. Return actual bounds, channel handling, source and clip hashes, duration and any gain. | Select a region in the editor, then Preview or Attach to chat. |
| Add `audio_compare` | Hear a reference and alternatives in one labeled WAV with a timeline. Accept explicit regions or a saved review, cue and revision. Return a reproducible recipe for review. | Compare in Library, Studio or Playground. |
| Extend `review_create` and `review_update` | Save the question, recipe and optional recommendation independently of user feedback. Open only the finished shortlist. | Add comparison to cue, edit question, reorder or reveal takes. |
| Add `review_annotate` | Append an attributed observation or revision request to a take and interval without rewriting the board. | Comment here, drag a range, reply or resolve. |

Illustrative `audio_compare` input, with abbreviated placeholders for IDs.

```json
{
  "projectId": "<project>",
  "items": [
    { "assetId": "<initial>", "startSeconds": 1, "endSeconds": 4.5 },
    { "assetId": "<revision>", "startSeconds": 1, "endSeconds": 4.5 }
  ],
  "mode": "sequence",
  "gapMs": 400,
  "levels": "match-window-rms",
  "labels": "blind"
}
```

The result contains one audio block and a small map. In one possible order,
A covers 0–3.50 s and B covers 3.90–7.40 s. A comment at 4.60 s maps to
1.70 s in B's source. Ignore clicks in the gap. Store exact half-open source
frame ranges, rates, gains, fades, channel conversion and source hashes. For
overlaps, let the user pick a layer or comment on the mix. In blind mode,
shuffle once and return an opaque comparison ID and label-relative times.
Keep the source mapping in main. Let `audio_compare` take that ID to replay
or reveal the mapping. Saving the comparison on a review pins it to that
revision. Blind labels cannot erase prior knowledge.

Default to original levels. Offer explicit matching over comparable active
regions, display the method and gain, and attenuate the set together for
headroom. Skip matching silence or unreliable windows with an explanation.
Never match away the difference when judging dynamics or mix balance. Preserve
source channels for the user's full audition. Allow a labeled mono fold-down
or separate left and right checks when the model path is mono. A mono clip
cannot settle stereo placement.

Start with two or three takes in one bounded clip. If they do not fit,
return a suggested split before rendering. For long music, request a short
itinerary of named passages such as opening, transition, return and ending.
Track actual intervals heard separately from requested ones. For voice, take
the same line with enough surrounding speech to hear pacing. Offer a pass
without the script first, then compare uncertain words with the exact script.

### 2. Generate with a specific question in mind

1. **Find the starting point.** Extend `search_assets` with compact, paged
   results filtered by kind, duration, parent, role, review and tags. Add
   **Use as reference** and **Ask about this selection** on every card.
   A user can hand the agent a sound or range without knowing an ID. An
   authorized local file goes through `import_audio`. Pin its project and
   asset ID before listening. Never infer scope from the visible tab.
   Legacy [search](../src/main/store.ts) returns full records, which
   can include entire arrangement recipes. Return a short list of IDs, names,
   durations, matching moments and related takes first. Use `inspect_asset`
   for the full recipe only after choosing a candidate.
2. **Plan distinct alternatives.** Save the cue's action, context, reference,
   what must stay fixed and one question per alternative. “Same latch, more
   weight” suggests a controlled local change. “Try wood and stone” suggests
   two directions. Existing `generate_sounds` count repeats one prompt.
   Use separate prompts and request IDs for different directions within the
   authorized total. Keep local synthesis, imported samples and paid generation
   explicit. A parent ID records lineage and supplies no audio conditioning.
3. **Listen before presenting.** Read completed job IDs, group mixes with
   their stems and variations, and compare short takes against the brief.
   Flag duplicates by hash. Keep misses available with a reason. If a great
   contact is buried in a poor take, mark its range and use the existing
   sampler or trim path. “A's contact with B's tail” should become an editable
   arrangement with both sources pinned. Carry these marks into the
   [planned sampling tools](roadmap.md#3-sampling).
4. **Try one fix cheaply.** Add `arrangement_preview` and **Try changes** in
   Studio. Preview an existing revision with a temporary patch, fixed seed,
   region and optional solo or mute. Render enough preceding audio to preserve
   effects and tails. A full mix with one layer muted reveals its contribution
   through the master chain. Solo reveals its character. Avoid filling the
   library with experiments. **Keep as take** commits the exact recipe and
   render with a revision check. Listen again if the final render differs.
5. **Try it in use.** Extend `audio_compare` with a finite sequence of
   timed triggers, optional background asset and gains. **Try in context**
   renders the same short scene with each candidate. For a pickup, try one
   isolated hit, five at game speed, then five over the same music passage.
   For a door, check whether the latch still reads under ambience. For a loop,
   include entry, two wraps and release. Use one rendered preview through the
   existing player. No remote playback scheduler or game integration is needed.
6. **Decide when to stop.** Present a clear favorite with a meaningful
   alternative, or say why none are ready. Stop on a satisfied brief, a taste
   question, exhausted authorization or an uncertain job. Never buy extra
   candidates to improve a ranking. Keep all requested outputs accessible.

### 3. Make the next round better

Keep measurements, model impressions and listener decisions separate. For a
model note save the comparison, interval, model and transport when known,
what it heard, uncertainty and proposed change. A useful note reads “The
second tap sounds pitched to me. Try a drier debris layer.” A user can
disagree without erasing it. Index observations separately from prompts so
“find the take with the little double tap” can return a playable moment even
when the prompt never mentioned it. Show who supplied that description.

Use `review_wait` for external agents and include annotation changes in its
events. In chat, **Send feedback** starts a turn with the saved cue revision
and selected ranges. An old round remains readable. Keep decisions attached
to the take the listener actually chose. Never carry acceptance to a new
render. Recommendations have no effect on selected-cue exports.

## Implementation order and checks

**First release.** Start with
`audio_compare`, a saved cue recipe and comments. Use the existing
[media owner](../src/main/media.ts), [clip renderer](../src/main/audio.ts)
and [operation registry](../src/main/operations.ts). Share rendering between
[chat](../src/main/service.ts), [MCP](../src/cli/index.ts) and
[review cards](../src/renderer/ReviewPanel.tsx). Keep review playback keys
specific to the cue, take and range. Serve exact comparison bytes on demand,
with separate access to full originals. Fail visibly on changed inputs,
including a changed MIDI bank. Preserve old boards, revision checks,
attribution, completion locks and separate save/open outcomes. Scope every
comparison ID to its project. A comparison can use the same asset twice at
different ranges while the cue still has one candidate per asset. If the
listener is choosing an actual cut for export, save each cut as a derivative
before offering it as a candidate.

Keep audio preparation local. Show which excerpts are being attached to
which chat target. Only include audio needed for the task. On a model or
provider switch, keep prior media out of the outgoing history until the user
chooses to share it there. A human-only review should work even when the
agent can receive only text.

The first implementation also addressed these three issues in the original workflow.

* The [WAV reader path](../src/main/media.ts) advertised 60 seconds before
  the renderer enforces 30 seconds and a roughly 3 MiB PCM limit. Return one
  effective limit. Chat keeps only three audio items in model history, so four
  individual calls can evict the first before the next model response.
* [Codex dispatch](../src/main/index.ts) assumed audio support. The [generic
  filter](https://github.com/Dorely/SfxChat/blob/26fa0dc1e01529c528dc5e8d210b275462eb9b92/src/main/providers/generic/capabilities.ts) permits unknown
  capability. Distinguish unavailable, unverified, delivered and actually
  assessed. If media fails, keep the jobs and board usable and omit failed
  media from subsequent requests. Never silently send audio to another model.
* Update [assistant instructions](https://github.com/Dorely/SfxChat/blob/26fa0dc1e01529c528dc5e8d210b275462eb9b92/src/main/assistant.ts) and the [shared
  skill](../resources/skill/SKILL.md) to request a listening pass where
  supported. The [editing guide](../resources/skill/references/editing.md)
  previously ruled out mixing despite the local arrangement engine. Teach the
  agent to use that engine for controlled revisions.

**Next** add selection handoff, compact search, saved observations and
temporary Studio changes. Then add in-context scenes and reuse them in
reviews. Defer automatic similarity indexing until real searches show
where tags, listening notes and excerpt comparisons fall short.

**Manual acceptance for the first release.** Have an external agent and
an audio-capable in-app model request the same two excerpts. Check the WAV
hash and timeline and verify the saved board opens silently. Compare in the
browser, pin the second take at 4.60 s, confirm the agent receives 1.70 s
in the correct source, then verify stale writes, archived reads and export
of the chosen original without preview gain. Repeat with an identical pair,
an oversized request and a text-only model. Check Windows and Linux transports.
The user should be able to answer the question without scrubbing, reading a
prompt or finding a file.
