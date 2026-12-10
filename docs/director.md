# Video Director

Self-hosted pipeline at `/director`: brief → keyframes (nano-banana-pro) → Seedance 2 image-to-video clips → ffmpeg stitch + burned-in captions → MP4.

## Run

```bash
npm install
export MUAPI_API_KEY=your_key      # server-side only; spends MuAPI credits
export DIRECTOR_TOKEN=choose-a-secret   # REQUIRED if the server is reachable by anyone else
npm run dev                         # open http://localhost:3000/director
```

Requires `ffmpeg` on the server. Output is written to `$DIRECTOR_DIR` (default: OS temp dir).

## Notes
- Jobs are held in memory: single-process hosting only (restart loses job state).
- Audio comes from Seedance's native sound; there is no separate TTS/music step.
- Cost: shots × clip length of Seedance generation, plus one image per shot. Default is 3 shots × 10 s.
