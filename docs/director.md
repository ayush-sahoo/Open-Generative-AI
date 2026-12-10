# Video Director

Self-hosted pipeline at `/director`: brief → keyframes (nano-banana-pro) → Seedance 2 image-to-video clips → ffmpeg stitch + burned-in captions → MP4.

## Run

```bash
npm install
export MUAPI_API_KEY=your_key      # server-side only; spends MuAPI credits
export DIRECTOR_TOKEN=choose-a-secret   # REQUIRED if the server is reachable by anyone else
export ANTHROPIC_API_KEY=your_key  # optional: Claude writes the shot list + captions (model: DIRECTOR_LLM_MODEL, default claude-sonnet-5-5)
npm run dev                         # open http://localhost:3000/director
```

Requires `ffmpeg` on the server. Output is written to `$DIRECTOR_DIR` (default: OS temp dir).

## Notes
- Jobs are held in memory: single-process hosting only (restart loses job state).
- Shot list: if `ANTHROPIC_API_KEY` is set, Claude plans the shots, prompts and captions; on any failure it falls back to the fixed template. Captions you type in the UI override Claude's.
- Audio comes from Seedance's native sound; there is no separate TTS/music step.
- Cost: shots × clip length of Seedance generation, plus one image per shot. Default is 3 shots × 10 s.
