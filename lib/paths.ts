import path from 'node:path';
import fs from 'node:fs';

export function dataDir(): string {
  const dir = process.env.BALASH_DATA_DIR ?? path.join(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function dbPath(): string {
  return path.join(dataDir(), 'balash.db');
}
