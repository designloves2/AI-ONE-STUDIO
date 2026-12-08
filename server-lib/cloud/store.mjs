// Files of the cloud (RunningHub) backend. Kept in the user's home folder, never inside the app or the repository,
// because they hold API keys. AOS_CLOUD_DIR overrides the folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const dir = () => process.env.AOS_CLOUD_DIR || path.join(os.homedir(), '.ai-one-studio', 'cloud');

export function load(name) {
  try { const d = JSON.parse(fs.readFileSync(path.join(dir(), `${name}.json`), 'utf8')); return d && typeof d === 'object' ? d : {}; }
  catch { return {}; }
}

/** merge `patch` into the stored object and return the result */
export function save(name, patch) {
  const next = { ...load(name), ...patch };
  fs.mkdirSync(dir(), { recursive: true });
  const file = path.join(dir(), `${name}.json`);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
  return next;
}
