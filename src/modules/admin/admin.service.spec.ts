const decorator = () => () => undefined;

jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
}));

jest.mock('typeorm', () => ({
  Repository: class Repository {},
  DataSource: class DataSource {},
  LessThan: jest.fn((value) => ({ _type: 'lessThan', _value: value })),
  Entity: decorator,
  PrimaryGeneratedColumn: decorator,
  PrimaryColumn: decorator,
  Column: decorator,
  ManyToOne: decorator,
  OneToMany: decorator,
  ManyToMany: decorator,
  OneToOne: decorator,
  JoinColumn: decorator,
  JoinTable: decorator,
  CreateDateColumn: decorator,
  UpdateDateColumn: decorator,
  DeleteDateColumn: decorator,
  Index: decorator,
  Unique: decorator,
}));

jest.mock('@entities/index', () => ({
  Post: class Post {},
  User: class User {},
  Category: class Category {},
  Tag: class Tag {},
  PostTag: class PostTag {},
  Ban: class Ban {},
  Setting: class Setting {},
  OperationLog: class OperationLog {},
  Reply: class Reply {},
}));

import { AdminService } from './admin.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminMaintenanceService } from './admin-maintenance.service';

function createService(overrides: {
  postRepository?: Record<string, jest.Mock>;
  replyRepository?: Record<string, jest.Mock>;
  userRepository?: Record<string, jest.Mock>;
  settingsService?: Record<string, jest.Mock>;
  pointsService?: Record<string, jest.Mock>;
} = {}) {
  const postRepository = {
    count: jest.fn().mockResolvedValue(0),
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    ...overrides.postRepository,
  };
  const replyRepository = {
    count: jest.fn().mockResolvedValue(0),
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    ...overrides.replyRepository,
  };
  const userRepository = {
    count: jest.fn().mockResolvedValue(0),
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    save: jest.fn().mockResolvedValue(undefined),
    ...overrides.userRepository,
  };
  const settingsService = {
    get: jest.fn().mockResolvedValue(null),
    ...overrides.settingsService,
  };
  const pointsService = {
    awardPoints: jest.fn().mockResolvedValue(undefined),
    ...overrides.pointsService,
  };
  const redisService = {
    del: jest.fn().mockResolvedValue(0),
  };
  const postActivityService = {
    markPostActive: jest.fn().mockResolvedValue(undefined),
    recalculatePostActivity: jest.fn().mockResolvedValue(undefined),
  };

  const moderationService = new AdminModerationService(
    postRepository as any,
    replyRepository as any,
    userRepository as any,
    {} as any, // dataSource
    settingsService as any,
    pointsService as any,
    redisService as any,
    postActivityService as any,
  );
  const maintenanceService = new AdminMaintenanceService(
    postRepository as any,
    replyRepository as any,
    {} as any, // category
    {} as any, // operationLog
    {} as any, // sessionAudit
    {} as any, // dataSource
    settingsService as any,
  );
  const service = new AdminService(
    {} as any, // statsService
    moderationService,
    maintenanceService,
  );

  return {
    service,
    moderationService,
    maintenanceService,
    postRepository,
    replyRepository,
    userRepository,
    settingsService,
    pointsService,
    redisService,
    postActivityService,
  };
}

describe('AdminService', () => {
  it('returns sidebar-compatible badge counts and falls back to the legacy announcement key', async () => {
    const { service, settingsService } = createService({
      postRepository: {
        count: jest.fn().mockResolvedValue(2),
      },
      replyRepository: {
        count: jest.fn().mockResolvedValue(3),
      },
      userRepository: {
        count: jest.fn().mockResolvedValue(1),
      },
      settingsService: {
        get: jest.fn().mockImplementation(async (key: string) => {
          if (key === 'announce_enabled') return null;
          if (key === 'show_announcement') return 'true';
          return null;
        }),
      },
    });

    await expect(service.getBadgeCounts()).resolves.toEqual({
      moderation_pending: 6,
      announce_active: 1,
      pending_posts: 2,
      pending_replies: 3,
      pending_avatars: 1,
      show_announce: true,
    });

    expect(settingsService.get).toHaveBeenCalledWith('announce_enabled');
    expect(settingsService.get).toHaveBeenCalledWith('show_announcement');
  });

  it('routes moderation actions by item type', async () => {
    const { service, replyRepository, userRepository, pointsService, redisService, postActivityService } = createService({
      replyRepository: {
        findOne: jest.fn().mockResolvedValue({ id: 9, post_id: 88, user_id: 7, status: 'pending' }),
      },
      userRepository: {
        findOne: jest.fn().mockResolvedValue({
          id: 5,
          avatar_url: null,
          pending_avatar_url: '/uploads/avatars/pending.png',
          avatar_status: 'pending',
        }),
      },
    });

    await service.approveModerationItem('reply', 9);
    await service.rejectModerationItem('avatar', 5);

    expect(replyRepository.update).toHaveBeenCalledWith(9, { status: 'published' });
    expect(postActivityService.markPostActive).toHaveBeenCalledWith(88);
    // Regression: this used to assert the stale `post:detail:v4:` literal while the
    // reader wrote v6, so the assertion passed while moderation invalidated nothing.
    expect(redisService.del).toHaveBeenCalledWith('post:detail:v6:88');
    expect(redisService.del).toHaveBeenCalledWith('post:88');
    expect(redisService.del).not.toHaveBeenCalledWith('post_view:88');
    expect(pointsService.awardPoints).toHaveBeenCalledWith(7, 'create_reply', 'reply', 9);
    expect(userRepository.update).toHaveBeenCalledWith(5, {
      pending_avatar_url: null,
      avatar_status: 'rejected',
    });
  });

  it('recalculates topic activity when rejecting a published reply', async () => {
    const { service, postActivityService } = createService({
      replyRepository: {
        findOne: jest.fn().mockResolvedValue({ id: 9, post_id: 88, status: 'published' }),
      },
    });

    await service.rejectReply(9);

    expect(postActivityService.recalculatePostActivity).toHaveBeenCalledWith(88);
  });

  it('normalizes boolean pin values before updating posts', async () => {
    const { service, postRepository } = createService({
      postRepository: {
        findOne: jest.fn().mockResolvedValue({ id: 240, is_pinned: 1 }),
      },
    });

    await service.pinPost(240, true as any);
    await service.bulkPinPosts([240, 241], false as any);

    expect(postRepository.update).toHaveBeenNthCalledWith(1, 240, { is_pinned: 1 });
    expect(postRepository.update).toHaveBeenNthCalledWith(2, [240, 241], { is_pinned: 0 });
  });
});

describe('AdminService durable post approval', () => {
  it('locks the pending post and records publication with the same transaction; duplicate approval does not enqueue again', async () => {
    const { service, moderationService, pointsService } = createService();
    const row = { id: 33, user_id: 7, status: 'pending' };
    const manager = { findOne: jest.fn(async () => row), update: jest.fn(async (_entity, _id, change) => { Object.assign(row, change); }) };
    const events = { publish: jest.fn().mockResolvedValue({ id: 1 }) };
    (moderationService as any).dataSource = { transaction: async (work: any) => work(manager) };
    (moderationService as any).events = events;
    await expect(service.approvePost(33)).resolves.toBeUndefined();
    await expect(service.approvePost(33)).resolves.toBeUndefined();
    expect(manager.findOne).toHaveBeenCalledWith(expect.anything(), { where: { id: 33 }, lock: { mode: 'pessimistic_write' } });
    expect(events.publish).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'ForumPostPublished', aggregateId: 33 }), manager);
    expect(pointsService.awardPoints).not.toHaveBeenCalled();
  });
});

describe('Admin reply approval outbox', () => {
  it('approves and enqueues within one row-locked transaction', async () => {
    const { service, moderationService, pointsService, postActivityService } = createService();
    const row = { id: 9, post_id: 88, status: 'pending' };
    const manager = { findOne: jest.fn(async () => row), update: jest.fn(async () => undefined) };
    const events = { publish: jest.fn(async () => undefined) };
    (moderationService as any).events = events;
    (moderationService as any).dataSource = { transaction: (run: any) => run(manager) };
    await service.approveReply(9);
    expect(manager.findOne).toHaveBeenCalledWith(expect.anything(), { where: { id: 9 }, lock: { mode: 'pessimistic_write' } });
    expect(manager.update).toHaveBeenCalledWith(expect.anything(), 9, { status: 'published' });
    expect(events.publish).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'ForumReplyPublished', aggregateId: 9 }), manager);
    expect(pointsService.awardPoints).not.toHaveBeenCalled();
    expect(postActivityService.markPostActive).not.toHaveBeenCalled();
  });

  it('does not re-enqueue an already published reply and does not commit if enqueue fails', async () => {
    const { service, moderationService } = createService();
    const row = { id: 9, post_id: 88, status: 'published' };
    const manager = { findOne: jest.fn(async () => row), update: jest.fn(async () => undefined) };
    const events = { publish: jest.fn(async () => { throw new Error('outbox unavailable'); }) };
    let committed = false;
    (moderationService as any).events = events;
    (moderationService as any).dataSource = { transaction: async (run: any) => { const result = await run(manager); committed = true; return result; } };
    await service.approveReply(9);
    expect(events.publish).not.toHaveBeenCalled();
    row.status = 'pending'; committed = false;
    await expect(service.approveReply(9)).rejects.toThrow('outbox unavailable');
    expect(committed).toBe(false);
  });
});

describe('AdminService approval outbox failures', () => {
  it('does not commit publication if the outbox insertion fails, allowing approval to be retried', async () => {
    const { service, moderationService, pointsService } = createService();
    const stored = { id: 33, user_id: 7, status: 'pending' };
    let committed = false;
    const events = { publish: jest.fn().mockRejectedValue(new Error('outbox write failed')) };
    (moderationService as any).events = events;
    (moderationService as any).dataSource = { transaction: async (work: any) => {
      const staged = { ...stored };
      const manager = { findOne: async () => staged, update: async (_entity: unknown, _id: number, change: object) => { Object.assign(staged, change); } };
      await work(manager);
      Object.assign(stored, staged); committed = true;
    } };
    await expect(service.approvePost(33)).rejects.toThrow('outbox write failed');
    expect(committed).toBe(false);
    expect(stored.status).toBe('pending');
    expect(pointsService.awardPoints).not.toHaveBeenCalled();
  });
});
