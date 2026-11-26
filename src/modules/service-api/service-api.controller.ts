import {
  Body,
  Controller,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PostsService } from '../posts/posts.service';
import { RepliesService } from '../replies/replies.service';
import { ForumApiKeyGuard } from '../../common/guards/forum-api-key.guard';
import { SkipPhoneVerification } from '../../common/decorators/skip-phone-verification.decorator';
import { ServiceCreatePostDto } from './dto/service-create-post.dto';
import { ServiceCreateReplyDto } from './dto/service-create-reply.dto';
import { ExternalActorResolverService } from './external-actor-resolver.service';

@Controller('service-api')
@SkipPhoneVerification()
@UseGuards(ForumApiKeyGuard)
export class ServiceApiController {
  constructor(
    private actorResolver: ExternalActorResolverService,
    private postsService: PostsService,
    private repliesService: RepliesService,
  ) {}

  @Post('posts')
  async createPost(@Body() body: ServiceCreatePostDto) {
    const user = await this.actorResolver.resolveServiceWritableUser(body);
    const post = await this.postsService.create({
      title: body.title,
      content: body.content,
      category_id: body.category_id,
      server_id: body.server_id,
      required_group_id: body.required_group_id,
      post_type: body.post_type,
      tags: body.tags,
      status: body.status,
    }, user.id);

    return {
      success: true,
      user_id: user.id,
      post_id: post?.id ?? null,
      status: post?.status ?? null,
      post,
    };
  }

  @Post('posts/:postId/replies')
  async createReply(
    @Param('postId', ParseIntPipe) postId: number,
    @Body() body: ServiceCreateReplyDto,
  ) {
    const user = await this.actorResolver.resolveServiceWritableUser(body);
    const reply = await this.repliesService.createReplyForPost(postId, {
      content: body.content,
      parent_reply_id: body.parent_reply_id,
    }, user.id);

    return {
      success: true,
      user_id: user.id,
      post_id: postId,
      reply_id: reply.id,
      status: reply.status,
      reply,
    };
  }
}
