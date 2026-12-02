import path from "path";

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

  openaiApiKey: required("OPENAI_API_KEY"),
  openaiBaseUrl: optional("OPENAI_BASE_URL"),
  openaiModel: optional("OPENAI_MODEL", "gpt-4o-mini")!,

  comfy: {
    /** API key — only needed for Comfy Cloud, not for the self-hosted proxy. */
    apiKey: optional("COMFY_API_KEY"),
    /** e.g. http://127.0.0.1:8189 (comfy-api-proxy). Unset = Comfy Cloud. */
    baseUrl: optional("COMFY_BASE_URL"),
    workflowPath: optional("COMFY_WORKFLOW_PATH", "workflow.json")!,
    /** Node ids / input field names in the API-format workflow. */
    styleNodeId: required("COMFY_STYLE_NODE_ID"),
    styleFieldName: optional("COMFY_STYLE_FIELD_NAME", "text")!,
    lyricsNodeId: required("COMFY_LYRICS_NODE_ID"),
    lyricsFieldName: optional("COMFY_LYRICS_FIELD_NAME", "text")!,
    seedNodeId: optional("COMFY_SEED_NODE_ID"),
    seedFieldName: optional("COMFY_SEED_FIELD_NAME", "seed")!,
    outputNodeId: optional("COMFY_OUTPUT_NODE_ID")!,
    /** Timeout for job completion (ms). */
    runTimeoutMs: Number(optional("COMFY_RUN_TIMEOUT_MS", "600000")),
  },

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

  outputDir: path.resolve(optional("OUTPUT_DIR", "output") ?? "output"),

  /** How long to stay in the voice channel after the queue empties (minutes). */
  voiceIdleMinutes: Number(optional("VOICE_IDLE_MINUTES", "10")),
};
