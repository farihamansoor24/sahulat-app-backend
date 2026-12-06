import crypto from 'crypto';
import jwt from 'jsonwebtoken';

let ephemeralFallbackSecret = null;

export function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0) {
    return process.env.JWT_SECRET;
  }

  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32).toString('hex');
    console.warn(
      'JWT_SECRET is not set; using an in-memory ephemeral secret for this server process.'
    );
  }

  return ephemeralFallbackSecret;
}

export function signToken(user) {
  return jwt.sign(
    {
      id: String(user._id),
      role: user.role,
    },
    getJwtSecret(),
    {
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    }
  );
}

export function verifyJwtToken(token) {
  return jwt.verify(token, getJwtSecret());
}
