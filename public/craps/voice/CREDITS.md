# Craps dealer voices: sources and licences

All 8 dealer voices are synthetic. They were rendered offline on the box with **Kokoro-82M**
(hexgrad/Kokoro-82M, **Apache-2.0** licence; it allows commercial use and redistribution of the generated audio).
They ran through the `kokoro-onnx` runtime (MIT) with model files `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx releases.
Kokoro's built-in voice styles were used as shipped. No real person's voice was cloned.

| id | Dealer name | Kokoro voice | Description |
|----|-------------|--------------|-------------|
| f1 | Jade   | af_heart   | Warm, confident American woman |
| f2 | Bella  | af_bella   | Bright, high-energy American woman |
| f3 | Kora   | af_kore    | Crisp, punchy American woman |
| f4 | Emma   | bf_emma    | Lively British woman |
| m1 | Mike   | am_michael | Classic Vegas-style American man (default) |
| m2 | Rex    | am_fenrir  | Deep, booming American man |
| m3 | Rocky  | am_puck    | Playful, upbeat American man |
| m4 | George | bm_george  | Smooth British man |

**Processing (ffmpeg):** speed 1.08-1.12x; high-pass at 90 Hz; leading and trailing silence trimmed; a light room echo (two short taps at 23 ms and 41 ms, about -20 dB); loudness normalised to -15 LUFS.
**Output:** mono 24 kHz, 56 kbps, as mp3 and m4a (AAC).

- **Script:** /workspace/craps-voice/lines.json (36 call types, 2-3 variants each).
- **Generator:** /workspace/craps-voice/gen.py and finish.py.
- **Clips:** public/craps/voice/<id>/<key>_<n>.(mp3|m4a).
- **Manifest:** public/craps/voice/manifest.js.

## Casino ambience (December 2026 rebuild)
The ambience was rebuilt from the existing CC0 clip (freesound 438129, craigsmith, "G16-05-Casino Ambience").

- **Length:** 24 s → 100 s.
- **Source segments:** random 6-12 s segments, each pitch/time-shifted ±4.5%, joined with 1.5 s equal-power crossfades.
- **Layers:** two independent beds layered, the second at -5 dB.
- **Sprinkles:** distant, filtered chip, coin and dice sounds from the same CC0 pack, sprinkled every 2.5-8 s.
- **Loop seam:** 4 s equal-power crossfade.
- **Output:** mono 32 kHz, 96 kbps, mp3 and m4a.
- **Builder:** /workspace/craps-voice/amb/mk.py.
