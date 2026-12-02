ElevenLabs Music specifics. The prompt is the whole score: it carries genre, mood,
instrumentation, tempo, key, era, production notes, structure, and lyrics, and it may
use up to 4,100 characters. Lead with genre, mood, instrumentation, tempo, and
production era. Specify only the choices that matter to the brief. Describe sections
in playing order and include vocal entry cues when timing matters. Use concrete
production language for space and texture. For loops, specify the number of bars,
tempo, and parts that should carry through the seam, then validate the loop locally.
Length is a target between 3 seconds and 10 minutes. Leave it automatic when the
brief gives the model room to pace the track. Use `instrumental:true` for no vocals.
ElevenLabs
music providers default to `"latest"`, the newest non-deprecated model in ElevenLabs'
official API schema (currently `music_v2_5`); `list_audio_models` with `kind:"music"`
reports it. Omit the generation `model` to keep the provider's setting; pin an exact ID
for one request only when the user deliberately chooses an older model. Music v2 and
v2.5 understand studio production language, long-form section structure, mid-track
genre changes, and dense or fast vocal delivery. ElevenLabs retires Music v1 on
January 31, 2027. Choose Music v2.5 or Latest for new work. Longer tracks take
longer and can cost more, so use the length the brief needs.

SfxChat sends a text prompt with the requested length and instrumental setting.
Describe musical qualities directly and use original lyrics appropriate to the
brief. A `bad_prompt` error may include a suggested rewrite. Review it against
the brief and any approved generation scope before submitting a revised prompt.
