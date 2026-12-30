export type DetectedPlatform = "windows" | "linux" | "other";

export interface PlatformHints {
  readonly userAgent?: string;
  readonly platform?: string;
  readonly userAgentDataPlatform?: string;
}

function classifyPlatformHint(value: string | undefined): DetectedPlatform | undefined {
  const text = value?.trim().toLowerCase();
  if (!text) return undefined;

  if (
    /\bandroid\b|\biphone\b|\bipad\b|\bipod\b|\bios\b|\bmacintosh\b|\bmac\s?os\b|\bmacos\b|\bmacintel\b|\bdarwin\b|\bcros\b|\bchrome\s?os\b|\bchromebook\b/.test(
      text,
    )
  ) {
    return "other";
  }
  if (/windows|win32|win64|\bwin\b/.test(text)) return "windows";
  if (/linux|x11|bsd/.test(text)) return "linux";
  return undefined;
}

export function detectPlatform(hints: PlatformHints): DetectedPlatform {
  const signals = [hints.userAgentDataPlatform, hints.platform, hints.userAgent];

  if (signals.some((hint) => classifyPlatformHint(hint) === "other")) return "other";

  for (const hint of signals) {
    const detected = classifyPlatformHint(hint);
    if (detected === "windows" || detected === "linux") return detected;
  }
  return "other";
}
