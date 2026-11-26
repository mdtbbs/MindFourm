import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostsService } from './posts.service';
import { PostsController } from './posts.controller';
import { Post } from '@entities/post.entity';
import { User } from '@entities/user.entity';
import { Category } from '@entities/category.entity';
import { Tag } from '@entities/tag.entity';
import { PostTag } from '@entities/post-tag.entity';
import { Reply } from '@entities/reply.entity';
import { PostRevision } from '@entities/post-revision.entity';
import { ContentRelation } from '@entities/content-relation.entity';
import { Resource } from '@entities/resource.entity';
import { DatabaseModule } from '../../database/database.module';
import { PointsModule } from '../points/points.module';
import { GroupsModule } from '../groups/groups.module';
import { PluginsModule } from '../plugins/plugins.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminNotificationsModule } from '../admin-notifications/admin-notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { LogsModule } from '../logs/logs.module';
import { PostSummaryService } from './post-summary.service';
import { PostDetailService } from './post-detail.service';
import { PostRevisionsService } from './post-revisions.service';
import { PostActivityService } from './post-activity.service';
import { PostModerationService } from './post-moderation.service';
import { SearchModule } from '../search/search.module';
import { CustomEmojisModule } from '../custom-emojis/custom-emojis.module';
import { AttachmentsModule } from '../attachments/attachments.module';
import { EventsModule } from '../events/events.module';
import { TimelapseRefsModule } from '../timelapses/timelapse-refs.module';
import { ResourceEmbedModule } from '../resources/resource-embed.module';

@Module({
  imports: [
    DatabaseModule,
    EventsModule,
    TimelapseRefsModule,
    ResourceEmbedModule,
    PointsModule,
    GroupsModule,
    PluginsModule,
    NotificationsModule,
    AdminNotificationsModule,
    SettingsModule,
    SearchModule,
    CustomEmojisModule,
    AttachmentsModule,
    LogsModule,
    TypeOrmModule.forFeature([Post, User, Category, Tag, PostTag, Reply, PostRevision, ContentRelation, Resource]),
  ],
  providers: [PostsService, PostSummaryService, PostDetailService, PostRevisionsService, PostActivityService, PostModerationService],
  controllers: [PostsController],
  exports: [PostsService, PostSummaryService, PostDetailService, PostRevisionsService, PostActivityService, PostModerationService],
})
export class PostsModule {}
