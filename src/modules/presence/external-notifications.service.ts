import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../../entities/user.entity';

export const ALLOWED_EXTERNAL_NOTIFICATION_TYPES = ['friend_invite'] as const;
export type AllowedExternalNotificationType = typeof ALLOWED_EXTERNAL_NOTIFICATION_TYPES[number];

export interface FriendInviteRoomPayload {
  code: string;
  name: string;
  display_name: string;
  node_name: string;
}

export interface FriendInviteFromUser {
  id: number;
  username: string;
  avatar_url?: string;
}

export interface FriendInvitePayload {
  from_user: FriendInviteFromUser;
  room: FriendInviteRoomPayload;
  expires_in: number;
}

export interface SendExternalNotificationInput {
  user_id: number;
  type: string;
  payload: FriendInvitePayload;
}

export interface SendExternalNotificationResult {
  ok: boolean;
  error?: string;
  notification_id?: number;
}

/**
 * 外部服务端通知发送服务（从 ExternalNotificationsController 下沉数据访问与业务逻辑）
 */
@Injectable()
export class ExternalNotificationsService {
  private readonly logger = new Logger(ExternalNotificationsService.name);

  constructor(
    private readonly notificationsService: NotificationsService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async sendNotification(body: SendExternalNotificationInput): Promise<SendExternalNotificationResult> {
    if (!body || typeof body.user_id !== 'number' || !body.type) {
      return { ok: false, error: 'Missing user_id or type' };
    }

    if (!ALLOWED_EXTERNAL_NOTIFICATION_TYPES.includes(body.type as AllowedExternalNotificationType)) {
      return {
        ok: false,
        error: `Unsupported notification type. Allowed: ${ALLOWED_EXTERNAL_NOTIFICATION_TYPES.join(', ')}`,
      };
    }

    const targetUser = await this.userRepo.findOne({
      where: { id: body.user_id },
      select: ['id'],
    });
    if (!targetUser) {
      return { ok: false, error: 'user_id not found' };
    }

    if (body.type === 'friend_invite') {
      return this.handleFriendInvite(body.user_id, body.payload);
    }

    return { ok: false, error: 'Unhandled notification type' };
  }

  private async handleFriendInvite(
    userId: number,
    payload: FriendInvitePayload,
  ): Promise<SendExternalNotificationResult> {
    if (!payload || !payload.from_user || !payload.room) {
      return { ok: false, error: 'Invalid payload: missing from_user or room' };
    }

    const content = JSON.stringify(payload);

    try {
      const notification = await this.notificationsService.create({
        user_id: userId,
        type: 'friend_invite',
        actor_id: payload.from_user.id,
        content,
        emailEvent: false,
      });
      return { ok: true, notification_id: notification.id };
    } catch (err) {
      this.logger.error(`Failed to create friend_invite notification: ${(err as Error).message}`);
      return { ok: false, error: 'Failed to create notification' };
    }
  }
}
