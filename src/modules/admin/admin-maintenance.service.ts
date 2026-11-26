import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, LessThan } from 'typeorm';
import { Post, Category, Tag, OperationLog, Reply, SessionAudit } from '@entities/index';
import { SettingsService } from '../settings/settings.service';
import { TimelapseRefsService } from '../timelapses/timelapse-refs.service';

/**
 * 管理端帖子管理、标签合并与数据清理服务（从 AdminService 拆分）
 */
@Injectable()
export class AdminMaintenanceService {
  constructor(
    @InjectRepository(Post)
    private postRepository: Repository<Post>,
    @InjectRepository(Reply)
    private replyRepository: Repository<Reply>,
    @InjectRepository(Category)
    private categoryRepository: Repository<Category>,
    @InjectRepository(OperationLog)
    private operationLogRepository: Repository<OperationLog>,
    @InjectRepository(SessionAudit)
    private sessionAuditRepository: Repository<SessionAudit>,
    private dataSource: DataSource,
    private settingsService: SettingsService,
    @Optional() private timelapseRefs?: TimelapseRefsService,
  ) {}

  async getPosts(query: {
    page: number;
    limit: number;
    status?: string;
    category_id?: number;
  }): Promise<{
    data: any[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const { page, limit, status, category_id } = query;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (status && status !== 'all') where.status = status;
    if (category_id) where.category_id = category_id;

    const [data, total] = await this.postRepository.findAndCount({
      where,
      relations: ['user', 'category'],
      select: {
        id: true,
        user_id: true,
        category_id: true,
        title: true,
        status: true,
        is_pinned: true,
        view_count: true,
        like_count: true,
        created_at: true,
        updated_at: true,
        user: {
          id: true,
          username: true,
          email: true,
        },
        category: {
          id: true,
          name: true,
        },
      },
      order: { created_at: 'DESC' },
      skip,
      take: limit,
    });

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async bulkDeletePosts(postIds: number[]): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      for (const postId of postIds) {
        await manager.softDelete(Post, postId);
        await this.timelapseRefs?.removePostRefs(manager, postId);
      }
    });
  }

  async bulkPinPosts(postIds: number[], isPinned: number): Promise<void> {
    if (postIds.length === 0) {
      return;
    }
    await this.postRepository.update(postIds, { is_pinned: this.normalizePinnedValue(isPinned) });
  }

  async bulkMovePosts(postIds: number[], categoryId: number): Promise<void> {
    const category = await this.categoryRepository.findOne({
      where: { id: categoryId },
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }

    if (postIds.length === 0) {
      return;
    }

    await this.postRepository.update(postIds, { category_id: categoryId });
  }

  async pinPost(id: number, isPinned: number): Promise<Post> {
    await this.postRepository.update(id, { is_pinned: this.normalizePinnedValue(isPinned) });

    const post = await this.postRepository.findOne({
      where: { id },
      relations: ['user', 'category'],
    });

    if (!post) {
      throw new NotFoundException('Post not found');
    }

    return post;
  }

  async movePost(id: number, categoryId: number): Promise<Post> {
    const category = await this.categoryRepository.findOne({
      where: { id: categoryId },
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }

    await this.postRepository.update(id, { category_id: categoryId });

    const post = await this.postRepository.findOne({
      where: { id },
      relations: ['user', 'category'],
    });

    if (!post) {
      throw new NotFoundException('Post not found');
    }

    return post;
  }

  async mergeTags(fromId: number, toId: number): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const fromTag = await manager.findOne(Tag, { where: { id: fromId } });
      const toTag = await manager.findOne(Tag, { where: { id: toId } });

      if (!fromTag || !toTag) {
        throw new NotFoundException('Tag not found');
      }

      await manager.query(
        'UPDATE post_tags SET tag_id = ? WHERE tag_id = ?',
        [toId, fromId],
      );

      await manager.delete(Tag, fromId);
    });
  }

  async cleanupLogs(): Promise<number> {
    const retentionDays = await this.settingsService.getNumber('cleanup_log_retention_days');
    const days = retentionDays || 365;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    const result = await this.operationLogRepository.delete({
      created_at: LessThan(cutoffDate),
    });

    return result.affected || 0;
  }

  async cleanupSessions(): Promise<number> {
    const retentionDays = await this.settingsService.getNumber('cleanup_session_retention_days');
    const days = retentionDays || 30;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    const result = await this.sessionAuditRepository.delete({
      created_at: LessThan(cutoffDate),
    });

    return result.affected || 0;
  }

  async cleanupSoftDeleted(): Promise<number> {
    const retentionDays = await this.settingsService.getNumber('cleanup_soft_delete_retention_days');
    const days = retentionDays || 30;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    let count = 0;

    const postsResult = await this.postRepository.createQueryBuilder()
      .delete()
      .where('deleted_at < :cutoffDate', { cutoffDate })
      .execute();

    count += postsResult.affected || 0;

    const repliesResult = await this.replyRepository.createQueryBuilder()
      .delete()
      .where('deleted_at < :cutoffDate', { cutoffDate })
      .execute();

    count += repliesResult.affected || 0;

    return count;
  }

  private normalizePinnedValue(value: number | boolean | null | undefined): 0 | 1 {
    return value ? 1 : 0;
  }
}
