# Local audio engine sources and limitations

Reviewed 2026-10-13. `js-synthesizer` is pinned to **1.13.0**, with its plain
FluidSynth **2.4.6** Emscripten engine (without libsndfile). Read upstream
[js-synthesizer documentation](https://github.com/jet2jet/js-synthesizer) for
initialization, worker/AudioWorklet and Node rendering, and
[fluidsynth-emscripten](https://github.com/jet2jet/fluidsynth-emscripten) for build
requirements and LGPL terms. Exact revisions, runtime/source SHA-256 hashes,
archives, licenses and rebuild directions are in
[wasm-synthesis](../../third-party/wasm-synthesis/README.md). No upstream sources
were modified. Legacy assets retain their separate native FluidSynth 2.6.1 path.

Read the [W3C Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/) for normalized
biquad and low-pass equations. The 2026-12-16 review also covered its high-pass
and constant 0 dB peak-gain band-pass coefficients. These three filters divide
by a0. The EQ adds or subtracts a scaled low-pass component.
Read John Chowning, *The Synthesis of Complex Audio Spectra by Means of Frequency
Modulation*, JAES 21(7), 1973, pp. 526–534, equations and ratio/index/dynamic spectra
discussion in the [original paper mirror](https://charlesames.net/pdf/JohnChowning/frequency-modulation.pdf)
(digital 2007 version, opening three PDF pages). The instrument uses a sine carrier,
integrated modulator phase, exponentially decaying index and amplitude envelope.
It does not implement all paper examples or guarantee alias-free FM.

Custom algorithms are original implementation choices: polynomial discontinuity
correction on saw/square oscillators; one-pole instrument filtering; linear ADSR;
windowed overlapping grains; noise plus decaying inharmonic tones; envelope-follower
compression; feedback delay; four short feedback lines for reverb; tanh saturation;
sample clamp limiting. These are focused building blocks, not physical models,
commercial reverbs, true-peak mastering, or complete analog emulation. Triangle/FM,
resonator, saturation and pitched samples may alias. No paper is cited as validation
for an algorithm it does not describe. An Aalto dissertation was located but its
relevant algorithm chapter was not read and is not used as evidence.

The v0.4 additions use original synthesis and processing code. The additive
oscillator sums up to 24 sine partials with independent ratios, phase, decay
and two gain values. Partials fade out near Nyquist. Very bright layers can
still alias or overload the mix. Curves and oscillators run per voice, while
track automation is evaluated at block boundaries. Pitch motion integrates
playback position for active grains and samples. Grain position affects new
grains. Chorus uses opposing modulated delays, phaser uses four all-pass
stages per channel, ring modulation multiplies by a sinusoid and tremolo
modulates level. The crusher holds and quantizes samples deliberately.

Float processing does not prevent audible clipping. Limiting bounds sample
peaks only. PCM24 conversion does not add dither. A recipe seed determines
stored notes. The render seed drives opt-in performance changes and stochastic
voice sources unless a track pins its own seed. Each track can expand up to
200,000 pattern note slots, counted before chance filtering. Live playback and
export share the block core. Device output and buffering need separate checks.

Samples have a 256 MiB decoded cache and 64 MiB per-source file/decode bounds.
Long rendered WAVs are inspected via streaming ranges. Rendering is sequential by
mix/stem/variation rather than retaining every output track. Stems include track
inserts and separate bus returns but omit master processing: their sum is the
premaster signal, not the nonlinearly processed master. Exact loops omit tails and
optionally taper endpoints; measurements cannot establish perceptual seamlessness.
