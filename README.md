# Rosie Discord Bot

A Discord bot that generates songs and plays YouTube audio. Run `/generate` with an idea, and it will:

1. Ask OpenAI to write song lyrics from your idea
2. Run a ComfyUI workflow (via the Comfy API v2 / `@comfyorg/sdk`) with a **style** and **lyrics** text input
3. Post the resulting audio file in the channel and play it in your voice channel

Use `/play` to queue a YouTube video or search result in the same playback queue.

## Setup

```bash
bun install
cp .env.example .env   # then fill in your keys
```

You will also need:

- **Discord bot token** — https://discord.com/developers/applications
- **OpenAI API key** — https://platform.openai.com/api-keys
- **ComfyUI workflow** — export your workflow in **API format** (Save → Save (API Format)) to `workflow.json`.
  Configure which nodes receive the style/lyrics text via `COMFY_STYLE_NODE_ID` / `COMFY_LYRICS_NODE_ID` in `.env`.
- **ComfyUI access**, one of:
  - **Self-hosted**: run `pip install comfy-api-proxy && comfy-api-proxy` (serves API v2 on `http://127.0.0.1:8189` in front of ComfyUI on `8188`) and set `COMFY_BASE_URL`
  - **Comfy Cloud**: leave `COMFY_BASE_URL` unset and set `COMFY_API_KEY`
- **ffmpeg** on your PATH (needed for voice-channel playback)
- **yt-dlp** on your PATH (needed for YouTube playback), with **Node 22+** available for its YouTube challenge solving. On Windows: `winget install yt-dlp.yt-dlp`. Set `YTDLP_PATH` / `YTDLP_JS_RUNTIME` if the binaries are not on PATH.

## Run

```bash
bun run index.ts
```

## Docker

The Dockerfile builds a multi-arch (`linux/amd64`, `linux/arm64`) image with Bun, Node, ffmpeg, and yt-dlp. A GitHub Actions workflow (`.github/workflows/docker-publish.yml`) pushes it to GHCR on every push to `main` (`latest` + `sha-<sha>` tags) and on `v*.*.*` version tags (`x.y.z`, `x.y`):

```bash
docker pull ghcr.io/<owner>/rosiediscordbot:latest
```

Run it — mount your API-format `workflow.json` read-only and a writable output dir, and pass env vars via `--env-file`:

```bash
docker run -d --name rosie \
  --env-file .env \
  -v ./workflow.json:/app/workflow.json:ro \
  -v rosie-output:/app/output \
  ghcr.io/<owner>/rosiediscordbot:latest
```

If you use the self-hosted `comfy-api-proxy`, note that `127.0.0.1` inside the container points at the container itself — set `COMFY_BASE_URL=http://host.docker.internal:8189` and add `--add-host=host.docker.internal:host-gateway` on Linux.

If you set `YTDLP_COOKIES_FILE`, mount the cookies file read-only as well, for example `-v ./cookies.txt:/app/cookies.txt:ro`.

## Usage

### Play

```
/play query:https://www.youtube.com/watch?v=...
/play query:lofi beats
```

The bot joins your voice channel and streams the video's audio. A bare URL is used directly; anything else is searched and the first result is played. Videos longer than 15 minutes and live streams are rejected. `YTDLP_COOKIES_FILE` and `YTDLP_EXTRA_ARGS` cover age-restricted videos or a proxy.

### Generate

```
/generate prompt:a song about space cats count:5
```

- `prompt` (required) — what the songs should be about
- `count` (optional, 1–10, default 1) — how many **different** songs to generate;
  they are generated one at a time (ComfyUI runs a single job at a time) and
  queued as each one finishes, so playback starts while the rest are cooking

OpenAI decides the musical style and writes the lyrics; ComfyUI generates the audio. The bot plays it in your voice channel and posts a now-playing message with **Pause/Resume**, **Skip**, and **Stop** buttons.

The confirmation message includes the finished audio as a file attachment, so anyone in the channel can download it. Files over 25 MB (Discord's bot upload limit) are skipped.

### Playback controls

Every command also works from the buttons on the now-playing message.

```
/pause
/resume
/skip
/stop
/loop mode:Current song
/queue
/remove position:2
/remove all:true
```

- `/stop` clears the queue, resets the loop mode and leaves the voice channel
- `/loop` repeats either the current song or the whole queue once the queue runs out; `/stop` turns it back off
- `/queue` lists the current song, the numbered upcoming tracks and the loop mode - the numbers are what `/remove position:` expects
- `/remove` drops a single queued song by position, or empties the queue with `all:true`; it never touches the song that is playing (use `/skip` for that)

## Project layout

- `index.ts` — entry point
- `src/bot.ts` — Discord client: slash command dispatch, playback buttons
- `src/commands/` — one file per command family (`generate.ts`, `play.ts`, `playback.ts`), wired up in `index.ts`
- `src/playback/queue.ts` — per-guild queue + voice-channel playback (`@discordjs/voice`)
- `src/playback/card.ts` — Components V2 cards for playback messages
- `src/songs/lyrics.ts` — OpenAI lyric generation
- `src/songs/comfy.ts` — ComfyUI workflow execution + output download (all jobs serialized one-at-a-time)
- `src/songs/request.ts` — shared generate-and-queue pipeline used by the slash commands
- `src/youtube/extract.ts` — yt-dlp resolution + audio streaming
- `src/youtube/request.ts` — YouTube resolve-and-queue pipeline
- `src/ui/components.ts` — reusable Components V2 builders
- `src/ui/send.ts` — V2 send/reply/edit helpers (sets the `IsComponentsV2` flag)
- `src/config.ts` — env configuration
