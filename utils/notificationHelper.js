import Notification from '../models/Notification.js';
import { emitNotificationToUser } from '../sockets/socketHandler.js';

export async function createAndEmitNotification({
  recipientId,
  title,
  message,
  bookingId = null,
  type = 'booking',
}) {
  const notification = await Notification.create({
    recipientId,
    title,
    message,
    bookingId,
    type,
    isRead: false,
  });

  emitNotificationToUser(recipientId, notification);
  return notification;
}
