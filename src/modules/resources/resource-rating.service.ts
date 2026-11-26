import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Resource } from '@entities/resource.entity';
import { ResourceRating } from '@entities/resource-rating.entity';
import { isValidRating, ratingAggregateDelta } from './resource-rating.util';

/**
 * 资源评分服务（从 ResourcesService 拆分：事务悲观锁防并发丢更新 + 增量维护聚合评分）
 */
@Injectable()
export class ResourceRatingService {
  constructor(
    @InjectRepository(ResourceRating)
    private ratingRepository: Repository<ResourceRating>,
    private dataSource: DataSource,
  ) {}

  async upsertRating(resourceId: number, userId: number, rating: number): Promise<Resource> {
    if (!isValidRating(rating)) {
      throw new BadRequestException('评分必须是 1 到 5 的整数');
    }

    return this.dataSource.transaction(async (manager) => {
      const resource = await manager.findOne(Resource, { where: { id: resourceId } });
      if (!resource) {
        throw new NotFoundException('资源不存在');
      }

      const existingRating = await manager.findOne(ResourceRating, {
        where: { resource_id: resourceId, user_id: userId },
        lock: { mode: 'pessimistic_write' },
      });

      const oldRating = existingRating?.rating ?? null;

      if (existingRating) {
        await manager.update(ResourceRating, existingRating.id, { rating });
      } else {
        await manager.save(
          ResourceRating,
          manager.create(ResourceRating, {
            resource_id: resourceId,
            user_id: userId,
            rating,
          }),
        );
      }

      await this.applyRatingDelta(manager, resourceId, oldRating, rating);

      const updatedResource = await manager.findOne(Resource, {
        where: { id: resourceId },
        relations: ['user', 'category'],
      });

      return updatedResource!;
    });
  }

  async deleteRating(resourceId: number, userId: number): Promise<Resource> {
    return this.dataSource.transaction(async (manager) => {
      const resource = await manager.findOne(Resource, { where: { id: resourceId } });
      if (!resource) {
        throw new NotFoundException('资源不存在');
      }

      const existingRating = await manager.findOne(ResourceRating, {
        where: { resource_id: resourceId, user_id: userId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!existingRating) {
        throw new NotFoundException('未找到评分记录');
      }

      await manager.delete(ResourceRating, existingRating.id);

      await this.applyRatingDelta(manager, resourceId, existingRating.rating, null);

      const updatedResource = await manager.findOne(Resource, {
        where: { id: resourceId },
        relations: ['user', 'category'],
      });

      return updatedResource!;
    });
  }

  async getUserRating(resourceId: number, userId: number): Promise<number | null> {
    const rating = await this.ratingRepository.findOne({
      where: { resource_id: resourceId, user_id: userId },
    });

    return rating?.rating ?? null;
  }

  private async applyRatingDelta(
    manager: EntityManager,
    resourceId: number,
    oldRating: number | null,
    newRating: number | null,
  ): Promise<void> {
    const { countDelta, sumDelta } = ratingAggregateDelta(oldRating, newRating);
    if (countDelta === 0 && sumDelta === 0) {
      return;
    }

    await manager.query(
      `UPDATE resources
          SET rating_count = GREATEST(rating_count + ?, 0),
              rating_sum = GREATEST(rating_sum + ?, 0),
              rating_average = CASE WHEN rating_count > 0
                                    THEN ROUND(rating_sum / rating_count, 2)
                                    ELSE 0 END
        WHERE id = ?`,
      [countDelta, sumDelta, resourceId],
    );
  }
}
