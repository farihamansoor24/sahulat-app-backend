import User from '../models/User.js';
import { verifyJwtToken } from '../utils/jwt.js';

function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  if (!authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice(7).trim();
}

export async function verifyToken(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please provide a valid Bearer token.',
      });
    }

    const decoded = verifyJwtToken(token);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User associated with this token no longer exists.',
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication token.',
    });
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (token) {
      const decoded = verifyJwtToken(token);
      const user = await User.findById(decoded.id);
      if (user) {
        req.user = user;
      }
    }
  } catch {
    // Ignore invalid optional tokens on public endpoints
  }
  return next();
}

export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }

    return next();
  };
}

/**
 * Reusable ownership check middleware factory.
 * `getOwnerIds` can return a single ID, an array of allowed owner IDs, or a Promise resolving to them.
 */
export function requireOwnershipOrAdmin(getOwnerIds) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }

      if (req.user.role === 'admin') {
        return next();
      }

      const rawOwners = await getOwnerIds(req);
      const ownerList = Array.isArray(rawOwners) ? rawOwners : [rawOwners];
      const currentUserId = String(req.user._id);

      const isOwner = ownerList.some(
        (ownerId) => ownerId && String(ownerId) === currentUserId
      );

      if (!isOwner) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: you do not have permission to access this resource.',
        });
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
