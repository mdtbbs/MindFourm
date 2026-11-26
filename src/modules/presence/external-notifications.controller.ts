import {
  Controller,
  Post,
  Body,
  UseGuards,
} from '@nestjs/common';
import { ExternalApiKeyGuard } from '@common/guards/external-api-key.guard';
import { ExternalScope } from '@common/decorators/external-scope.decorator';
import { SkipPhoneVerification } from '@common/decorators/skip-phone-verification.decorator';
import {
  ExternalNotificationsService,
  SendExternalNotificationInput,
} from './external-notifications.service';

@Controller('external/v1/notifications')
@SkipPhoneVerification()
@UseGuards(ExternalApiKeyGuard)
export class ExternalNotificationsController {
  constructor(
    private readonly externalNotificationsService: ExternalNotificationsService,
  ) {}

  /**
   * POST /api/external/v1/notifications
   * 向指定用户发送外部服务端通知（当前支持 friend_invite）。
   */
  @Post()
  @ExternalScope('notifications:write')
  async sendNotification(@Body() body: SendExternalNotificationInput) {
    return this.externalNotificationsService.sendNotification(body);
  }
}
