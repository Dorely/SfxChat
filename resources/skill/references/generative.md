# Generative music and sound design

Start with a constraint the listener should recognize. It might be a pickup
and a falling interval, a contact time, or the order of three tiny sounds.
Choose separately what can move. The local engine can write an editable score,
perform it differently across takes and change the sound inside each note.
Use only the layers that help the brief.

## Write a phrase

Call local_catalog with topic patterns, synthesis or effects for focused
schemas. In arrangement_create.document.patterns or a pattern edit, supply
id, name and generator. Omit **both** notes and length. The result contains
ordinary editable notes, the length in beats and the original recipe.
Supplying explicit notes and length always plays those notes, including hand edits.
To regenerate, remove notes and length and keep the generator. Use a new ID
to preserve hand edits. Use summary:true on create, edit, get, render and job
reads to omit returned notes. Never write a summary back as a pattern.

Example document for arrangement_create, a four-beat turn over two harmonies.
Reuse it an octave lower, change the response or place a rest before the return.

```json
{
  "name": "Turning light", "length": 8, "seed": 31,
  "patterns": [{
    "id": "turn", "name": "Turn",
    "generator": {
      "phrases": [{"pitches":[60,64,67,71],"steps":8},{"pitches":[57,60,64,67],"steps":8}],
      "step": 0.25, "order": "motif", "motif": [0,2,1,3,-1],
      "rhythm": "X.x2x-x.", "swing": 0.12, "gate": 0.82, "seed": 9
    }
  }],
  "tracks": [{
    "id": "keys", "name": "Keys", "role": "Foreground",
    "instrument": {"type":"additive","motion":[
      {"source":"velocity","target":"morph","depth":0.8},
      {"source":"sine","target":"pitch","depth":0.12,"rate":5,"delay":0.08}
    ]},
    "performance": {"timing":0.012,"dynamics":0.05,"protect":0.85},
    "clips": [{"id":"a","name":"Twice","start":0,"length":8,"patternId":"turn","repeat":true}]
  }]
}
```

- Pitches are ordered MIDI numbers. Each row lasts steps × step quarter-note beats.
  Choose forward, reverse, bounce, random, walk, motif or chord. Pitch order restarts
  each row. Motif indexes the row from zero. With three pitches, 3 is the first
  up an octave and -1 the last down an octave. Supply a scale for melodic steps,
  a chord for arpeggiation, or a single note for percussion.
- voiceLead:true sorts the first voicing and minimizes summed pitch travel
  through cyclic inversions of later pitch classes. Use equal counts per row.
  For chord order, strum sets the signed fraction of each slot between
  first and last attacks. Negative reverses the stroke.
- Rhythm cycles continuously. Use x for hit, X to add accent and bypass chance,
  . for rest, - to extend the preceding hit and 2 through 8 for subdivisions
  of one hit. A tie can cross a row. To shift the accent against harmony, use
  different cycle lengths. Try X..x..x. over a second track playing x.x.x.
- Gate scales duration, swing delays odd grid indices by a fraction of a step.
  Negative swing advances them. Timing is ± fractions of a step, dynamics is ±
  velocity, chance thins unaccented hits. The generator seed fixes these choices.
  A clip must reference the pattern. Regenerating a longer pattern leaves clip
  lengths intact. Limit each pattern to 10,000 steps and 10,000 output notes.

## Develop a theme without rewriting a score

Use arrangement_get with patternId and optional noteOffset and noteLimit to
read just one pattern or page. In edits, type notes accepts patternId, upsert
(complete notes with stable IDs) and remove (note IDs). Copy the complete note
when revising its touch or cents. Keep IDs distinct. To make a response from
an existing motif, try these ordered edits in arrangement_preview or arrangement_edit.
In the example above this shortens the first clip, then puts the reply in the
second half and adds a little chorus.

```json
[
  {"type":"transform","input":{"patternId":"turn","copyId":"reply","mode":"retrograde"}},
  {"type":"transform","input":{"patternId":"reply","mode":"degree","scale":[0,2,4,5,7,9,11],"amount":2}},
  {"type":"transform","input":{"patternId":"reply","mode":"velocityRamp","amount":-0.25}},
  {"type":"clip","trackId":"keys","value":{"id":"a","name":"Call","start":0,"length":4,"patternId":"turn"}},
  {"type":"clip","trackId":"keys","value":{"id":"b","name":"Answer","start":4,"length":4,"patternId":"reply"}},
  {"type":"effect","trackId":"keys","value":{"id":"air","type":"chorus","params":{"depth":0.35,"mix":0.2}}}
]
```

Retrograde reflects each note's whole interval. Invert mirrors pitch about
axis. Degree first snaps to the closest scale tone (lower on ties, C=0), then
shifts by the requested number of scale steps. Rotate shifts onsets by beats
and wraps them. Articulation multiplies note lengths, with ends clipped to
the pattern. VelocityRamp adds a signed amount by the last onset. Use exact
mode spelling from local_catalog topic patterns. Omit copyId to edit in place.

Clip, effect and automation edits each replace one whole item by ID or append a
new one. Use `{"type":"removeFromTrack","trackId":"keys","collection":"effects","id":"air"}`
to undo that insert. Remove any automation that refers to it in the same request.
Pattern clip offsets are in beats. A repeated clip wraps the offset and fills
the clip to its end. Direct audio clip offsets use seconds.

## Perform a family of takes

Track performance affects pattern clips, including SoundFont. Render with a
specific seed and variations for consecutive seeds. This does not rewrite the
score. Timing here is ± **beats**, gate is ± fraction of duration, dynamics
is ± velocity. Transpose picks from a list of semitone offsets. Duplicate values
to weight a choice. Chance applies per onset, so simultaneous chord tones stay
together. Protect locks all notes at an onset if any meets the velocity threshold
before clip gain. A matching group name and seed share choices at matching beats across
tracks. For independent layers leave group out. Watch for shifted notes crossing
a neighbor or reaching a clip edge. MIDI export performs the saved document seed.

For a contact sound, protect the loud attack and put a quieter rattle on its own
track with chance 0.8, timing 0.01 and transpose [0,0,2,-3]. Protection applies
only to performance. Set fixedSeed on a track to hold its entire performance,
noise, grains and random motion steady across render seeds. A shape edit such
as `{"type":"shape","trackId":"body","fixedSeed":72}` locks it. Use fixedSeed:null
to unlock. A sidechain or shared bus can still react differently to other
tracks. Keep the source and processing unchanged for an isolated comparison.

## Build a short effect

Use this as the document in arrangement_create for a hollow contact followed
by smaller, less regular impacts. The grid is in beats at the default 120 BPM.
The first four rests leave room for the knock. A smooth gain lane settles the
scatter. Try arrangement_render with input `{"variations":3,"tailSeconds":0.15}`.
Listen for how soon the smaller sounds start and whether they obscure the knock.

```json
{
  "name":"Pebble spill","kind":"effect","length":2,"seed":17,
  "intent":"A hollow knock, then a small scatter that settles quickly.",
  "patterns":[
    {"id":"knock","name":"Knock","length":1,"notes":[{"id":"k","pitch":47,"start":0,"duration":0.29}]},
    {"id":"chips","name":"Scatter","generator":{
      "phrases":[{"pitches":[56,64,70,73],"steps":48}],"order":"random","step":0.04,
      "rhythm":"....X..x..x..xx.x.x2x.x.x..x...x.....x....x.....",
      "timing":0.4,"dynamics":0.26,"gate":0.58,"seed":12
    }}
  ],
  "tracks":[
    {"id":"body","name":"Knock","fixedSeed":17,
     "instrument":{"type":"resonator","params":{
       "attack":0.001,"noise":1,"cutoff":1250,"pitchFall":2,"decay":0.043,"sustain":0,"gain":1.1}},
     "clips":[{"id":"k","name":"Body","patternId":"knock","start":0,"length":1}],
     "effects":[{"id":"room","type":"reverb","params":{"mix":0.25,"size":0.14}}]},
    {"id":"grit","name":"Chips",
     "instrument":{"type":"resonator",
       "params":{"attack":0.001,"noise":1,"decay":0.009,"sustain":0,"gain":0.59,"cutoff":4300},
       "motion":[{"source":"random","target":"pan","depth":0.85},
                 {"source":"random","target":"cutoff","depth":1.4}]},
     "performance":{"timing":0.023,"chance":0.85,"transpose":[-3,0,5]},
     "clips":[{"id":"g","name":"Chips","patternId":"chips","start":0,"length":2}],
     "effects":[{"id":"floor","type":"reverb","params":{"mix":0.26,"size":0.12}}],
     "automation":[{"id":"settle","target":"gain","interpolation":"smooth",
       "points":[{"beat":0.16,"value":0.75},{"beat":1.9,"value":0.18}]}]}
  ]
}
```

## Shape the inside of a note

Use instrument.motion for up to 12 routes per instrument except SoundFont.
Direct audio clips bypass instrument motion. Use sampler or granular notes
for pitch gestures over source audio. Use SoundFont expression, bend and pedal
automation on the track. For a short pitch gesture, try this arrangement_preview
or arrangement_edit entry on an existing FM track named by ID ring.

```json
{
  "type":"shape","trackId":"ring","params":{"fmRatio":2.73,"fmIndex":1,"fmDecay":0},
  "motion":[
    {"source":"curve","target":"pitch","depth":19,
     "points":[{"at":0,"value":1,"power":0.32},{"at":0.08,"value":0},{"at":0.3,"value":-0.12}]},
    {"source":"drift","target":"fmIndex","rate":7,"depth":0.7},
    {"source":"random","target":"pan","depth":0.25}
  ]
}
```

To audition a starter instrument, use e.g. `{"type":"shape","trackId":"keys","patch":"Prism keys"}`.
Patch replaces the entire instrument first. Choose its exact name from
local_catalog topic synthesis. Check that existing automation still applies.
Shape can also set a subtractive waveform and merges instrument params.
Supplied motion, partials or performance replace
that whole field. Omit a field to retain it. Use motion:[] or performance:null
to clear. Preview before keeping. A targeted shape edit leaves clips untouched.

- Route output × depth adds to the base. Delay and curve times use seconds by
  default. Set clock to note for fractions of held duration. Rate is cycles per
  clock unit. Phase is in cycles. Curves start at zero time, values are -1 to 1,
  and the last value holds. Power below 1 reaches toward the next value early,
  above 1 moves late. A note clock continues through release.
- Sine and triangle repeat. Random picks one bipolar value per note, hold steps
  between seeded values and drift smooths them. Velocity uses 0–1 and key uses
  (MIDI pitch − 60) / 60. Set touch on individual notes from -1 to 1, then
  route source touch to e.g. morph or cutoff for timbre independent of velocity.
  Note cents gives ±100 cents of fine tuning on pitched local sources. SoundFont
  and MIDI export omit both note controls. Use gain for a linear offset, pan for stereo balance,
  pitch for semitones except on noise, cutoff for octaves on synthesized tones
  and noise. FM adds fmIndex, square waves pulseWidth, granular position and
  additive morph. Use motionUnits for depth bounds.
- Additive accepts up to 24 partials. Each ratio multiplies the fundamental.
  Gain blends toward endGain with morph. Decay is an exponential time constant
  in seconds, 0 sustains. Try ratios 1, 2.02, 3.97 with the top tone dying
  first. Change ratios independently of pitch for a different ringing object.
  Check headroom. Levels sum without automatic normalization.
- For granular scanning, keep grainSpread small and sweep position from 0
  toward 1. Grains starting near the end can run out of audio unless loop is
  enabled. For a wider layer try chorus. For a moving notch try phaser.
  Highpass removes low buildup, bandpass isolates a region, ring shifts spectral
  components, crusher reduces resolution, tremolo pulses the level. Rate and
  carrier are Hz. Check aliasing, mono compatibility and tails in context.

## Shape a longer gesture

Use an automation edit to put a beat-synchronized curve on a track. This one
swells a SoundFont section over four beats, repeating from beat 2. Lane IDs
upsert a full lane. Targets include gain, pan, instrument.PARAMETER and
effect.EFFECT_ID.PARAMETER. Avoid competing lanes for the same target.

```json
{"type":"automation","trackId":"strings","value":{
  "id":"breath","target":"instrument.expression","interpolation":"smooth",
  "points":[{"beat":2,"value":65},{"beat":4.5,"value":110}],"cycleBeats":4
}}
```

Keep all points within the first cycle. The lane returns to its first value
over the remaining time. Step holds each value until the next, linear ramps
at a constant rate, smooth eases in and out. Omit cycleBeats for a single
gesture that holds its final value. For independent motion, try different
cycle lengths on related layers.

These are original SfxChat examples and hypotheses. Use actual listening when
available. No measurement, recipe or generated alternative proves a creative fit.
