import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxUploadMb * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new AppError(400, 'INVALID_FILE_TYPE', 'Only PNG, JPEG, and WebP images are allowed'));
      return;
    }
    cb(null, true);
  },
});

export const uploadSingleImage = uploadMemory.single('file');

function detectMagicBytesMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export async function persistUploadedImage(
  restaurantId: string,
  file: Express.Multer.File
): Promise<string> {
  const verifiedMime = detectMagicBytesMime(file.buffer);
  if (!verifiedMime || !ALLOWED_MIME_TYPES.has(verifiedMime)) {
    throw new AppError(400, 'INVALID_FILE_SIGNATURE', 'Uploaded file content is not a valid image');
  }

  const ext = verifiedMime === 'image/png' ? 'png' : verifiedMime === 'image/webp' ? 'webp' : 'jpg';
  const safeName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;

  if (env.storageDriver === 'supabase' && env.supabaseUrl && env.supabaseServiceRoleKey) {
    const objectPath = `${restaurantId}/${safeName}`;
    const uploadEndpoint = `${env.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/${env.supabaseStorageBucket}/${objectPath}`;
    const res = await fetch(uploadEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.supabaseServiceRoleKey}`,
        apikey: env.supabaseServiceRoleKey,
        'Content-Type': verifiedMime,
        'x-upsert': 'true',
      },
      body: new Uint8Array(file.buffer),
    });
    if (!res.ok) {
      throw new AppError(502, 'STORAGE_ERROR', 'Failed to upload image to Supabase Storage');
    }
    return `${env.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${env.supabaseStorageBucket}/${objectPath}`;
  }

  const targetDir = path.join(env.uploadDir, restaurantId);
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, safeName);
  fs.writeFileSync(targetPath, file.buffer);
  return `/uploads/${restaurantId}/${safeName}`;
}
