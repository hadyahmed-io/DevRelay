import fs from 'node:fs';
import path from 'node:path';

export interface ResolvedExecutable {
  command: string;
  /** Arguments that must come before the caller's own (the script, when the tool runs on Node). */
  prefixArgs: string[];
}

/**
 * Turns the path of an installed tool into something `spawn` can start without a shell.
 *
 * On Windows, tools installed with npm are `.cmd` shims, which `spawn` refuses. Running them
 * through cmd.exe would mean quoting task text for a shell, so the shim is read instead and the
 * program it points to is started.
 */
export function toSpawnable(file: string): ResolvedExecutable {
  if (/\.(c|m)?js$/i.test(file)) return { command: process.execPath, prefixArgs: [file] };
  if (!/\.(cmd|bat)$/i.test(file)) return { command: file, prefixArgs: [] };
  const target = readNpmShimTarget(file);
  if (!target) throw new Error(`Could not work out which program ${file} starts.`);
  return target;
}

function readNpmShimTarget(shimPath: string): ResolvedExecutable | null {
  let text: string;
  try {
    text = fs.readFileSync(shimPath, 'utf8');
  } catch {
    return null;
  }
  const matches = [...text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:exe|c?js|mjs))"/gi)];
  for (const match of matches.reverse()) {
    const relative = match[1];
    if (!relative || /^node\.exe$/i.test(relative)) continue;
    const target = path.join(path.dirname(shimPath), relative);
    if (!fs.existsSync(target)) continue;
    return /\.exe$/i.test(target)
      ? { command: target, prefixArgs: [] }
      : { command: process.execPath, prefixArgs: [target] };
  }
  return null;
}
