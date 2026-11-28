import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, resolve } from 'node:path';
import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';

/// Private upload root. UPLOAD_DIR may be relative (./uploads in local development), and
/// res.sendFile needs an absolute path, so every stored file is addressed through here.
export const storageRoot = isAbsolute(env.UPLOAD_DIR) ? env.UPLOAD_DIR : resolve(process.cwd(), env.UPLOAD_DIR);

/// Turns a stored key such as "photos/12/ORIGINAL-ab12.jpg" into an absolute path, and refuses
/// any key that would escape the upload root.
export function absoluteStoragePath(key: string): string {
  const full = normalize(join(storageRoot, key));
  if (full !== storageRoot && !full.startsWith(storageRoot + '/') && !full.startsWith(storageRoot + '\\')) {
    throw new AppError('STORAGE_KEY_INVALID');
  }
  return full;
}

export async function writeStorageFile(key: string, data: Buffer): Promise<string> {
  const full = absoluteStoragePath(key);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, data, { flag: 'w' });
  return full;
}
