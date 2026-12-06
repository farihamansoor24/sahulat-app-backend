import { Server } from 'socket.io';
import User from '../models/User.js';
import { verifyJwtToken } from '../utils/jwt.js';

let ioInstance = null;

const VERCEL_ORIGIN_REGEX = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i;

export function initSocket(httpServer, allowedOrigins = []) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized) || VERCEL_ORIGIN_REGEX.test(normalized)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
  });

  ioInstance.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token;
      const headerAuth = socket.handshake.headers?.authorization;
      let token = null;

      if (typeof authToken === 'string' && authToken.trim()) {
        token = authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
      } else if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
        token = headerAuth.slice(7).trim();
      }

      if (!token) {
        return next(new Error('Authentication error: missing token'));
      }

      const decoded = verifyJwtToken(token);
      const user = await User.findById(decoded.id).select('_id name email role area');
      if (!user) {
        return next(new Error('Authentication error: user not found'));
      }

      socket.user = user;
      return next();
    } catch {
      return next(new Error('Authentication error: invalid or expired token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const userId = String(socket.user._id);
    const rooms = [`user_${userId}`];

    socket.join(`user_${userId}`);

    if (socket.user.role === 'provider') {
      const providerRoom = `provider_${userId}`;
      socket.join(providerRoom);
      rooms.push(providerRoom);
    }

    if (socket.user.role === 'admin') {
      socket.join('admin_room');
      rooms.push('admin_room');
    }

    socket.emit('connected', {
      userId,
      role: socket.user.role,
      rooms,
    });

    socket.on('disconnect', () => {
      // Room cleanup is handled automatically by Socket.IO
    });
  });

  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

export function emitNewJobAlert(providerId, payload) {
  if (!ioInstance || !providerId) return;
  const pid = String(providerId);
  ioInstance.to(`provider_${pid}`).to(`user_${pid}`).emit('new_job_alert', payload);
}

export function emitBookingStatusUpdated(customerId, providerId, payload) {
  if (!ioInstance) return;
  if (customerId) {
    ioInstance.to(`user_${String(customerId)}`).emit('booking_status_updated', payload);
  }
  if (providerId) {
    const pid = String(providerId);
    ioInstance.to(`provider_${pid}`).to(`user_${pid}`).emit('booking_status_updated', payload);
  }
}

export function emitNotificationToUser(recipientId, notification) {
  if (!ioInstance || !recipientId) return;
  ioInstance.to(`user_${String(recipientId)}`).emit('notification:new', notification);
}

export function emitToAdmins(eventName, payload) {
  if (!ioInstance) return;
  ioInstance.to('admin_room').emit(eventName, payload);
}
