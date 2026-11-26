import { Injectable, BadRequestException, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Post, User, Reply } from '@entities/index';
import { SettingsService } from '../settings/settings.service';
import { PointsService } from '../points/points.service';
import { RedisService } from '../../database/redis.service';
import * as fs from 'fs/promises';
import * as path from 'path';
import { EventsService } from '../events/events.service';
import { PostActivityService } from '../posts/post-activity.service';
import { TimelapseRefsService } from '../timelapses/timelapse-refs.service';
import { postDetailCacheKey } from '@common/utils/post-cache.util';

/**
 * 管理端审核队列与内容审批服务（从 AdminService 拆分）
 */
@Injectable()
export class AdminModerationService {
  constructor(
    @InjectRepository(Post)
    private postRepository: Repository<Post>,
    @InjectRepository(Reply)
    private replyRepository: Repository<Reply>,
    @InjectRepository(User)
    private userRepository: Repository<User>,
    private dataSource: DataSource,
    private settingsService: SettingsService,
    private pointsService: PointsService,
    private redisService: RedisService,
    private postActivityService: PostActivityService,
    @Optional() private events?: EventsService,
    @Optional() private timelapseRefs?: TimelapseRefsService,
  ) {}

  private async deleteLocalAvatar(avatarUrl?: string | null): Promise<void> {
    if (!avatarUrl?.startsWith('/uploads/avatars/')) return;
    await fs.unlink(path.resolve(`.${avatarUrl}`)).catch(() => undefined);
  }

  /**
   * 获取待审核角标计数
   */
  async getBadgeCounts(): Promise<{
    moderation_pending: number;
    announce_active: number;
    pending_posts: number;
    pending_replies: number;
    pending_avatars: number;
    show_announce: boolean;
  }> {
    const [pending_posts, pending_replies, pending_avatars, announceEnabled, legacyAnnounceSetting] =
      await Promise.all([
        this.postRepository.count({
          where: { status: 'pending' },
        }),
        this.replyRepository.count({
          where: { status: 'pending' },
        }),
        this.userRepository.count({
          where: { avatar_status: 'pending' },
        }),
        this.settingsService.get('announce_enabled'),
        this.settingsService.get('show_announcement'),
      ]);

    const show_announce = announceEnabled === 'true'
      || (announceEnabled === null && legacyAnnounceSetting === 'true');

    return {
      moderation_pending: pending_posts + pending_replies + pending_avatars,
      announce_active: show_announce ? 1 : 0,
      pending_posts,
      pending_replies,
      pending_avatars,
      show_announce,
    };
  }

  /**
   * 获取待审核队列（支持按类型过滤或合并 posts / replies / avatars）
   */
  async getModerationQueue(type: string, page: number, limit: number): Promise<{
    data: any[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const skip = (page - 1) * limit;

    if (type === 'all') {
      const take = skip + limit;
      const [posts, replies, avatars] = await Promise.all([
        this.postRepository.findAndCount({
          where: { status: 'pending' },
          relations: ['user', 'category'],
          order: { created_at: 'ASC' },
          take,
        }),
        this.replyRepository.findAndCount({
          where: { status: 'pending' },
          relations: ['user', 'post'],
          order: { created_at: 'ASC' },
          take,
        }),
        this.userRepository.findAndCount({
          where: { avatar_status: 'pending' },
          order: { updated_at: 'ASC' },
          take,
        }),
      ]);

      const combined = [
        ...posts[0].map((item) => ({
          id: item.id,
          item_type: 'post',
          title: item.title,
          content: item.content,
          author_username: item.user?.username || '',
          created_at: item.created_at,
        })),
        ...replies[0].map((item) => ({
          id: item.id,
          item_type: 'reply',
          content: item.content,
          author_username: item.user?.username || '',
          created_at: item.created_at,
          post_id: item.post_id,
        })),
        ...avatars[0].map((item) => ({
          id: item.id,
          item_type: 'avatar',
          content: item.pending_avatar_url || '',
          author_username: item.username || '',
          created_at: item.updated_at,
          avatar_url: item.pending_avatar_url,
        })),
      ].sort((left, right) => {
        const dateOrder = left.created_at.getTime() - right.created_at.getTime();
        if (dateOrder !== 0) return dateOrder;
        const typeOrder = left.item_type.localeCompare(right.item_type);
        return typeOrder || left.id - right.id;
      });
      const total = posts[1] + replies[1] + avatars[1];

      return {
        data: combined.slice(skip, skip + limit),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    }

    if (type === 'posts' || type === 'post') {
      const [data, total] = await this.postRepository.findAndCount({
        where: { status: 'pending' },
        relations: ['user', 'category'],
        order: { created_at: 'ASC' },
        skip,
        take: limit,
      });

      return {
        data: data.map((item) => ({
          id: item.id,
          item_type: 'post',
          title: item.title,
          content: item.content,
          author_username: item.user?.username || '',
          created_at: item.created_at,
        })),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    } else if (type === 'replies' || type === 'reply') {
      const [data, total] = await this.replyRepository.findAndCount({
        where: { status: 'pending' },
        relations: ['user', 'post'],
        order: { created_at: 'ASC' },
        skip,
        take: limit,
      });

      return {
        data: data.map((item) => ({
          id: item.id,
          item_type: 'reply',
          content: item.content,
          author_username: item.user?.username || '',
          created_at: item.created_at,
          post_id: item.post_id,
        })),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    } else if (type === 'avatars' || type === 'avatar') {
      const [data, total] = await this.userRepository.findAndCount({
        where: { avatar_status: 'pending' },
        order: { updated_at: 'ASC' },
        skip,
        take: limit,
      });

      return {
        data: data.map((item) => ({
          id: item.id,
          item_type: 'avatar',
          content: item.pending_avatar_url || '',
          author_username: item.username || '',
          created_at: item.updated_at,
          avatar_url: item.pending_avatar_url,
        })),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    }

    return {
      data: [],
      total: 0,
      page,
      limit,
      totalPages: 0,
    };
  }

  /**
   * 审批通过帖子
   */
  async approvePost(id: number): Promise<void> {
    if (this.events) {
      await this.dataSource.transaction(async manager => {
        const post = await manager.findOne(Post, { where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!post) throw new NotFoundException('Post not found');
        if (post.status === 'published') return;
        await manager.update(Post, id, { status: 'published' });
        await this.timelapseRefs?.syncPostRefs(manager, id, post.content_json, 'published');
        await this.events!.publish({
          eventKey: 'ForumPostPublished',
          aggregateType: 'Post',
          aggregateId: id,
          payload: { post_id: id },
        }, manager);
      });
      await this.invalidatePostCache(id).catch(error => console.warn('Approved post cache invalidation failed:', error.message));
      return;
    }
    const post = await this.postRepository.findOne({ where: { id } });
    if (!post) throw new NotFoundException('Post not found');
    await this.dataSource.transaction(async (manager) => {
      await manager.update(Post, id, { status: 'published' });
      await this.timelapseRefs?.syncPostRefs(manager, id, post.content_json, 'published');
    });
    await this.invalidatePostCache(id);
    if (post.status !== 'published') {
      await this.pointsService.awardPoints(post.user_id, 'create_post', 'post', post.id)
        .catch(error => console.warn('Approved post points failed after commit:', error.message));
    }
  }

  /**
   * 驳回帖子（标记 deleted 并记录 deleted_at）
   */
  async rejectPost(id: number, reason?: string | null): Promise<void> {
    const updateData: any = { status: 'deleted', deleted_at: new Date() };
    if (reason) updateData.reject_reason = reason;
    await this.dataSource.transaction(async (manager) => {
      await manager.update(Post, id, updateData);
      await this.timelapseRefs?.removePostRefs(manager, id);
    });
    await this.invalidatePostCache(id);
  }

  /**
   * 审批通过回复
   */
  async approveReply(id: number): Promise<void> {
    if (this.events) {
      const reply = await this.dataSource.transaction(async (manager) => {
        const row = await manager.findOne(Reply, { where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!row) throw new NotFoundException('Reply not found');
        if (row.status === 'published') return row;
        await manager.update(Reply, id, { status: 'published' });
        await this.events!.publish({
          eventKey: 'ForumReplyPublished',
          aggregateType: 'Reply',
          aggregateId: id,
          payload: { reply_id: id },
        }, manager);
        return row;
      });
      await this.invalidatePostCache(reply.post_id).catch((error) => console.warn('Approved reply cache invalidation failed:', error.message));
      return;
    }
    const reply = await this.replyRepository.findOne({ where: { id } });
    if (!reply) throw new NotFoundException('Reply not found');
    await this.replyRepository.update(id, { status: 'published' });
    try {
      await this.postActivityService.markPostActive(reply.post_id);
      await this.invalidatePostCache(reply.post_id);
      if (reply.status !== 'published') {
        await this.pointsService.awardPoints(reply.user_id, 'create_reply', 'reply', reply.id);
      }
    } catch (error) {
      console.warn('Approved reply effects failed after commit:', (error as Error).message);
    }
  }

  /**
   * 驳回回复
   */
  async rejectReply(id: number): Promise<void> {
    const reply = await this.replyRepository.findOne({ where: { id } });
    await this.replyRepository.update(id, { status: 'deleted', deleted_at: new Date() });
    if (reply) {
      if (reply.status === 'published') {
        await this.postActivityService.recalculatePostActivity(reply.post_id);
      }
      await this.invalidatePostCache(reply.post_id);
    }
  }

  /**
   * 审批通过头像
   */
  async approveAvatar(userId: number): Promise<void> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.pending_avatar_url) {
      throw new BadRequestException('No pending avatar');
    }
    await this.deleteLocalAvatar(user.avatar_url);
    user.avatar_url = user.pending_avatar_url;
    user.pending_avatar_url = null;
    user.avatar_status = 'approved';
    await this.userRepository.save(user);
  }

  /**
   * 驳回头像
   */
  async rejectAvatar(userId: number): Promise<void> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    await this.deleteLocalAvatar(user.pending_avatar_url);
    await this.userRepository.update(userId, {
      pending_avatar_url: null,
      avatar_status: 'rejected',
    });
  }

  async approveModerationItem(type: string, id: number): Promise<void> {
    if (type === 'reply' || type === 'replies') return this.approveReply(id);
    if (type === 'avatar' || type === 'avatars') return this.approveAvatar(id);
    return this.approvePost(id);
  }

  async rejectModerationItem(type: string, id: number, reason?: string | null): Promise<void> {
    if (type === 'reply' || type === 'replies') return this.rejectReply(id);
    if (type === 'avatar' || type === 'avatars') return this.rejectAvatar(id);
    return this.rejectPost(id, reason);
  }

  private async invalidatePostCache(postId: number): Promise<void> {
    await this.redisService.del(`post:${postId}`);
    await this.redisService.del(postDetailCacheKey(postId));
  }
}
