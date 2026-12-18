# Speech server

The pipeline talks to any OpenAI-compatible `POST {baseURL}/audio/speech` server: a hosted API or one you run yourself. Set `tts.baseURL`, `tts.model`, `tts.voice` and, when the server needs one, `tts.apiKey` in `pdg.config.json`; `node bin/pdg.js tts-check` tries them. Docker is not needed when you use a hosted endpoint.
Default config: `baseURL = http://localhost:8880/v1`, `model = kokoro`, `voice = af_heart`, the settings of the Kokoro server below.

## Example: run Kokoro yourself (CPU, Docker)

```
docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
docker logs -f kokoro      # wait until the server reports it is ready (first start downloads the model)
```

Stop / start later: `docker stop kokoro` / `docker start kokoro`.
(The `-cpu` image is the right one for a machine without an NVIDIA GPU.)

## Smoke test

```
curl -s http://localhost:8880/v1/audio/speech \
  -H 'Content-Type: application/json' \
  -d '{"model":"kokoro","input":"Hello from the demo pipeline.","voice":"af_heart","response_format":"wav"}' \
  -o /tmp/kokoro-test.wav
ffprobe -v error -show_entries stream=codec_name,sample_rate,channels -of default=nw=1 /tmp/kokoro-test.wav
ffprobe -v error -show_entries format=duration -of csv=p=0 /tmp/kokoro-test.wav
```

Expected: a WAV file (`pcm_s16le`, usually 24000 Hz, 1 channel) with a duration of about 2 to 3 seconds. Play it once to hear the voice.

## Changing voice, speed or pronunciations

Edit `pdg.config.json`:

```json
{
  "$schema": "./pdg.config.schema.json",
  "tts": { "voice": "af_heart", "speed": 1 },
  "pronunciations": { "GSC": "G S C" }
}
```

Changing any of these (or the audio settings) automatically re-synthesises the affected scenes.

## Use

```
node bin/pdg.js collect <demo>
node bin/pdg.js synthesize <demo>              # real TTS server
node bin/pdg.js synthesize <demo> --mock       # offline test tones, no server
node bin/pdg.js synthesize <demo> --only <id>  # re-synthesise one scene
node bin/pdg.js synthesize <demo> --force      # re-synthesise everything
```

Output: `.build/<demo>/audio/<id>.wav` and `.build/<demo>/durations.json`.