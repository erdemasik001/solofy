export type Level = "info" | "warn" | "error";
export type Logger = (level: Level, event: string, fields?: Record<string, unknown>) => void;

/** One JSON object per line. */
export function jsonLogger(
  verifier: string,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  return (level, event, fields = {}) =>
    write(JSON.stringify({ ts: new Date().toISOString(), level, verifier, event, ...fields }));
}
