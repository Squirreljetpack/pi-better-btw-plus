import { copyToClipboard } from "@earendil-works/pi-coding-agent";

const MAX_OSC52_ENCODED_LENGTH = 100_000;

/**
 * Emit an OSC 52 clipboard sequence on stdout (<= 100 KB base64).
 * Wraps in DCS passthrough inside GNU screen (`$STY`); inside tmux and
 * modern terminals the bare OSC 52 sequence is forwarded directly.
 */
export function emitOsc52(
  text: string,
  write: (sequence: string) => void = (s) => {
    process.stdout.write(s);
  },
): boolean {
  const base64 = Buffer.from(text, "utf8").toString("base64");
  if (base64.length > MAX_OSC52_ENCODED_LENGTH) return false;
  const sequence = process.env.STY
    ? `\x1bP\x1b]52;c;${base64}\x07\x1b\\`
    : `\x1b]52;c;${base64}\x07`;
  write(sequence);
  return true;
}

/**
 * Copy text to the clipboard, preferring OSC 52 (works reliably over SSH,
 * tmux, and Wayland) and falling back to pi's native `copyToClipboard`
 * when the payload exceeds the OSC 52 size limit.
 */
export async function copyToClipboardOsc52First(text: string): Promise<void> {
  if (emitOsc52(text)) return;
  await copyToClipboard(text);
}
