import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import { Post } from '@entities/post.entity';
import { Category } from '@entities/category.entity';
import { PostTag } from '@entities/post-tag.entity';
import { Reply } from '@entities/reply.entity';
import { RedisService } from '../../database/redis.service';
import { EventBusService } from '../plugins/event-bus.service';
import { NotificationsService } from '../notifications/notifications.service';
import { postDetailCacheKey } from '@common/utils/post-cache.util';
import { NOTIFICATION_TYPES, VISIBLE_REPLY_STATUSES } from '@common/utils/constants';
import { PostActor, isStaffActor } from './post-actor.util';
import { TimelapseRefsService } from '../timelapses/timelapse-refs.service';

/**
 * 帖子状态变更与管理操作服务（从 PostsService 拆分：软/硬删除、置顶、锁定、最佳回复、移动分类、浏览计数）
 */
@Injectable()
export class PostModerationService {
  constructor(
    @InjectRepository(Post)
    private postRepository: Repository<Post>,
    @InjectRepository(Category)
    private categoryRepository: Repository<Category>,
    private dataSource: DataSource,
    private redisService: RedisService,
    private eventBus: EventBusService,
    private notificationsService: NotificationsService,
    @Optional() private timelapseRefs?: TimelapseRefsService,
  ) {}

  async softDelete(id: number, userId: number, userRole: string): Promise<void> {
    const post = await this.postRepository.findOne({
      where: { id },
      relations: ['user'],
    });

    if (!post) {
      throw new NotFoundException('帖子不存在');
    }

    const isOwner = post.user_id === userId;
    const canDeleteAny = userRole === 'admin' || userRole === 'moderator';

    if (!isOwner && !canDeleteAny) {
      throw new ForbiddenException('无权限删除此帖子');
    }

    await this.eventBus.execute('post.delete', { post, userId });

    // 帖子删除与战报引用释放必须同事务，否则战报会永久绑定一个已不存在的帖子。
    await this.dataSource.transaction(async (manager) => {
      await manager.softDelete(Post, id);
      await this.timelapseRefs?.removePostRefs(manager, id);
    });

    await this.invalidatePostCache(id);

    this.eventBus.execute('post.deleted', { post, userId }).catch((err) =>
      console.error('post.deleted hook error:', err),
    );
  }

  async hardDelete(id: number): Promise<void> {
    const post = await this.postRepository.findOne({
      where: { id },
    });

    if (!post) {
      throw new NotFoundException('帖子不存在');
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.delete(PostTag, { post_id: id });
      await manager.delete(Post, id);
      await this.timelapseRefs?.removePostRefs(manager, id);
    });

    await this.invalidatePostCache(id);
  }

  async incrementViewCount(id: number): Promise<void> {
    const cacheKey = `post_view:${id}`;
    const viewed = await this.redisService.get(cacheKey);

    if (!viewed) {
      await this.postRepository.increment({ id }, 'view_count', 1);
      await this.redisService.set(cacheKey, '1', 60);
    }
  }

  async pin(id: number, isPinned: number): Promise<Post> {
    await this.postRepository.update(id, { is_pinned: isPinned });
    await this.invalidatePostCache(id);

    const post = await this.postRepository.findOne({
      where: { id },
      relations: ['user', 'category'],
    });

    if (!post) {
      throw new NotFoundException('帖子不存在');
    }

    return post;
  }

  async setLocked(
    postId: number,
    locked: boolean,
    actor: PostActor,
  ): Promise<{ id: number; is_locked: boolean }> {
    if (!isStaffActor(actor)) {
      throw new ForbiddenException('无权限锁定或解锁帖子');
    }

    const post = await this.postRepository.findOne({
      where: { id: postId },
      select: { id: true },
    });
    if (!post) {
      throw new NotFoundException('帖子不存在');
    }

    await this.postRepository.update(postId, { is_locked: locked ? 1 : 0 });
    await this.invalidatePostCache(postId);

    return { id: postId, is_locked: locked };
  }

  async setBestReply(
    postId: number,
    replyId: number | null,
    actor: PostActor,
  ): Promise<{ id: number; best_reply_id: number | null }> {
    const markedReply = await this.dataSource.transaction(async (manager) => {
      const post = await manager.findOne(Post, {
        where: { id: postId },
        select: { id: true, user_id: true, best_reply_id: true },
      });
      if (!post) {
        throw new NotFoundException('帖子不存在');
      }

      if (post.user_id !== actor.id && !isStaffActor(actor)) {
        throw new ForbiddenException('只有帖子作者或管理组可以设置最佳答案');
      }

      let reply: Reply | null = null;
      if (replyId !== null) {
        reply = await manager.findOne(Reply, {
          where: {
            id: replyId,
            post_id: postId,
            status: In(VISIBLE_REPLY_STATUSES),
          },
          select: { id: true, user_id: true, content: true },
        });
        if (!reply) {
          throw new BadRequestException('该回复不存在或不属于此帖子');
        }
      }

      await manager.update(Post, postId, { best_reply_id: replyId });

      return reply;
    });

    await this.invalidatePostCache(postId);

    if (markedReply && markedReply.user_id !== actor.id) {
      this.notificationsService.create({
        user_id: markedReply.user_id,
        type: NOTIFICATION_TYPES.best_answer,
        actor_id: actor.id,
        post_id: postId,
        reply_id: markedReply.id,
        content: markedReply.content,
      }).catch((err) =>
        console.error('best answer notification error:', err),
      );
    }

    return { id: postId, best_reply_id: replyId };
  }

  async move(id: number, categoryId: number): Promise<Post> {
    const category = await this.categoryRepository.findOne({
      where: { id: categoryId },
    });

    if (!category) {
      throw new BadRequestException('分类不存在');
    }

    await this.postRepository.update(id, { category_id: categoryId });
    await this.invalidatePostCache(id);

    const post = await this.postRepository.findOne({
      where: { id },
      relations: ['user', 'category'],
    });

    if (!post) {
      throw new NotFoundException('帖子不存在');
    }

    return post;
  }

  async invalidatePostCache(postId: number): Promise<void> {
    await this.redisService.del(`post:${postId}`);
    await this.redisService.del(postDetailCacheKey(postId));
  }
}
