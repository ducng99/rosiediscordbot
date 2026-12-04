# Rosie Discord Bot

A Discord bot that plays YouTube audio. Use `/play` to queue a YouTube video or search result in a voice channel.

## Setup

```bash
bun install
cp .env.example .env   # then fill in your keys
```

You will also need:

- **Discord bot token** — https://discord.com/developers/applications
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

Run it and pass env vars via `--env-file`:

```bash
docker run -d --name rosie \
  --env-file .env \
  ghcr.io/<owner>/rosiediscordbot:latest
```

If you set `YTDLP_COOKIES_FILE`, mount the cookies file read-only, for example `-v ./cookies.txt:/app/cookies.txt:ro`.

## Usage

### Play

```
/play query:https://www.youtube.com/watch?v=...
/play query:lofi beats
```

The bot joins your voice channel and streams the video's audio. A bare URL is used directly; anything else is searched and the first result is played. Videos longer than 15 minutes and live streams are rejected. `YTDLP_COOKIES_FILE` and `YTDLP_EXTRA_ARGS` cover age-restricted videos or a proxy.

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
- `src/commands/` — one file per command family (`play.ts`, `playback.ts`), wired up in `index.ts`
- `src/playback/queue.ts` — per-guild queue + voice-channel playback (`@discordjs/voice`)
- `src/playback/card.ts` — Components V2 cards for playback messages
- `src/youtube/extract.ts` — yt-dlp resolution + audio streaming
- `src/youtube/request.ts` — YouTube resolve-and-queue pipeline
- `src/ui/components.ts` — reusable Components V2 builders
- `src/ui/send.ts` — V2 send/reply/edit helpers (sets the `IsComponentsV2` flag)
- `src/config.ts` — env configuration