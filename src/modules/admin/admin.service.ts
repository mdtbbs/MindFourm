import { Injectable } from '@nestjs/common';
import { Post } from '@entities/index';
import { StatsService } from '../stats/stats.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminMaintenanceService } from './admin-maintenance.service';

/**
 * 管理后台门面服务：将统计、审核队列与帖子/清理维护职责分别委托给对应子领域服务。
 */
@Injectable()
export class AdminService {
  constructor(
    private statsService: StatsService,
    private moderationService: AdminModerationService,
    private maintenanceService: AdminMaintenanceService,
  ) {}

  async getStats(rangeDays: 1 | 7 | 30 | 90 = 7) {
    return this.statsService.getDashboardStats(rangeDays);
  }

  async getBadgeCounts() {
    return this.moderationService.getBadgeCounts();
  }

  async getPosts(query: {
    page: number;
    limit: number;
    status?: string;
    category_id?: number;
  }) {
    return this.maintenanceService.getPosts(query);
  }

  async bulkDeletePosts(postIds: number[]): Promise<void> {
    return this.maintenanceService.bulkDeletePosts(postIds);
  }

  async bulkPinPosts(postIds: number[], isPinned: number): Promise<void> {
    return this.maintenanceService.bulkPinPosts(postIds, isPinned);
  }

  async bulkMovePosts(postIds: number[], categoryId: number): Promise<void> {
    return this.maintenanceService.bulkMovePosts(postIds, categoryId);
  }

  async pinPost(id: number, isPinned: number): Promise<Post> {
    return this.maintenanceService.pinPost(id, isPinned);
  }

  async movePost(id: number, categoryId: number): Promise<Post> {
    return this.maintenanceService.movePost(id, categoryId);
  }

  async getModerationQueue(type: string, page: number, limit: number) {
    return this.moderationService.getModerationQueue(type, page, limit);
  }

  async approvePost(id: number): Promise<void> {
    return this.moderationService.approvePost(id);
  }

  async rejectPost(id: number, reason?: string | null): Promise<void> {
    return this.moderationService.rejectPost(id, reason);
  }

  async approveReply(id: number): Promise<void> {
    return this.moderationService.approveReply(id);
  }

  async rejectReply(id: number): Promise<void> {
    return this.moderationService.rejectReply(id);
  }

  async approveAvatar(userId: number): Promise<void> {
    return this.moderationService.approveAvatar(userId);
  }

  async rejectAvatar(userId: number): Promise<void> {
    return this.moderationService.rejectAvatar(userId);
  }

  async approveModerationItem(type: string, id: number): Promise<void> {
    return this.moderationService.approveModerationItem(type, id);
  }

  async rejectModerationItem(type: string, id: number, reason?: string | null): Promise<void> {
    return this.moderationService.rejectModerationItem(type, id, reason);
  }

  async mergeTags(fromId: number, toId: number): Promise<void> {
    return this.maintenanceService.mergeTags(fromId, toId);
  }

  async cleanupLogs(): Promise<number> {
    return this.maintenanceService.cleanupLogs();
  }

  async cleanupSessions(): Promise<number> {
    return this.maintenanceService.cleanupSessions();
  }

  async cleanupSoftDeleted(): Promise<number> {
    return this.maintenanceService.cleanupSoftDeleted();
  }
}
