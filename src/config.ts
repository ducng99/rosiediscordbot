function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback?: string): string | undefined {
  return process.env[name] ?? fallback;
}

export const config = {
  discordToken: required("DISCORD_BOT_TOKEN"),
  /** Optional: register slash commands to this guild only (instant, dev-friendly). */
  discordGuildId: optional("DISCORD_GUILD_ID"),

  youtube: {
    /** Path to the yt-dlp binary. */
    ytdlpPath: optional("YTDLP_PATH", "yt-dlp")!,
    /** JS runtime for yt-dlp (Node 22+). Empty string disables the flag. */
    jsRuntime: optional("YTDLP_JS_RUNTIME", "node")!,
    /** Optional cookies.txt export for age-restricted or bot-checked videos. */
    cookiesFile: optional("YTDLP_COOKIES_FILE"),
    /** Extra yt-dlp args, whitespace separated (no shell quoting). */
    extraArgs: optional("YTDLP_EXTRA_ARGS", "")!,
    maxDurationSec: Number(optional("YTDLP_MAX_DURATION_SEC", "900")),
    resolveTimeoutMs: Number(optional("YTDLP_RESOLVE_TIMEOUT_MS", "60000")),
    maxQueueSize: Number(optional("YTDLP_MAX_QUEUE", "25")),
  },

  /** How long to stay in the voice channel after the queue empties (minutes). */
  voiceIdleMinutes: Number(optional("VOICE_IDLE_MINUTES", "10")),
};
