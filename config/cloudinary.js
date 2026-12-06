import { v2 as cloudinary } from 'cloudinary';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const LOCAL_UPLOADS_DIR = path.resolve(__dirname, '..', 'uploads');

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

/**
 * Uploads a Multer file buffer to Cloudinary if configured, or falls back
 * gracefully to storing inside server/uploads/ with path traversal confinement.
 */
export async function uploadDocument(file, folder = 'sahulat/provider-docs') {
  if (!file || !file.buffer) {
    throw new Error('Invalid file buffer provided for upload.');
  }

  if (isCloudinaryConfigured()) {
    const isPdf = file.mimetype === 'application/pdf';
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: isPdf ? 'raw' : 'image',
          allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
        },
        (error, result) => {
          if (error) {
            return reject(error);
          }
          return resolve({
            url: result.secure_url,
            publicId: result.public_id,
            storage: 'cloudinary',
          });
        }
      );
      stream.end(file.buffer);
    });
  }

  // Graceful local fallback when Cloudinary credentials are absent
  await fs.mkdir(LOCAL_UPLOADS_DIR, { recursive: true });
  const ext = MIME_TO_EXT[file.mimetype] || '.bin';
  const safeFileName = `doc-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  const targetPath = path.resolve(LOCAL_UPLOADS_DIR, safeFileName);

  if (!targetPath.startsWith(LOCAL_UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid local upload target path.');
  }

  await fs.writeFile(targetPath, file.buffer);

  return {
    url: `/uploads/${safeFileName}`,
    publicId: safeFileName,
    storage: 'local',
  };
}

export { cloudinary, isCloudinaryConfigured };
