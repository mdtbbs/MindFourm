import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminService } from './admin.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminMaintenanceService } from './admin-maintenance.service';
import { AdminController } from './admin.controller';
import { OperationAuditService } from './operation-audit.service';
import { OperationAuditController } from './operation-audit.controller';
import { StatsModule } from '../stats/stats.module';
import { SettingsModule } from '../settings/settings.module';
import { LogsModule } from '../logs/logs.module';
import { BansModule } from '../bans/bans.module';
import { CategoriesModule } from '../categories/categories.module';
import { TagsModule } from '../tags/tags.module';
import { UsersModule } from '../users/users.module';
import { UploadsModule } from '../uploads/uploads.module';
import { PointsModule } from '../points/points.module';
import { AdminNotificationsModule } from '../admin-notifications/admin-notifications.module';
import { Post, User, Category, Tag, PostTag, Ban, Setting, OperationLog, Reply, SessionAudit } from '@entities/index';
import { EventsModule } from '../events/events.module';
import { PostsModule } from '../posts/posts.module';
import { TimelapseRefsModule } from '../timelapses/timelapse-refs.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Post, User, Category, Tag, PostTag, Ban, Setting, OperationLog, Reply, SessionAudit]),
    StatsModule,
    SettingsModule,
    LogsModule,
    BansModule,
    CategoriesModule,
    TagsModule,
    UsersModule,
    UploadsModule,
    PointsModule,
    AdminNotificationsModule,
    PostsModule,
    TimelapseRefsModule,
    EventsModule,
  ],
  controllers: [AdminController, OperationAuditController],
  providers: [AdminService, AdminModerationService, AdminMaintenanceService, OperationAuditService],
  exports: [AdminService, AdminModerationService, AdminMaintenanceService, OperationAuditService],
})
export class AdminModule {}
