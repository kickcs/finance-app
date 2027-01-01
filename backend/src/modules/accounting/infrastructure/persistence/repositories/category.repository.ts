import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Category } from '../../../domain/aggregates/category';
import { ICategoryRepository } from '../../../domain/repositories/category.repository.interface';
import { CategoryOrmEntity } from '../typeorm/category.orm-entity';
import { CategoryMapper } from '../mappers/category.mapper';

@Injectable()
export class CategoryRepository implements ICategoryRepository {
  constructor(
    @InjectRepository(CategoryOrmEntity)
    private readonly ormRepository: Repository<CategoryOrmEntity>,
  ) {}

  async findById(id: string, manager?: EntityManager): Promise<Category | null> {
    const repo = manager ? manager.getRepository(CategoryOrmEntity) : this.ormRepository;
    const ormEntity = await repo.findOne({ where: { id } });

    if (!ormEntity) {
      return null;
    }

    return CategoryMapper.toDomain(ormEntity);
  }

  async findByUserId(userId: string): Promise<Category[]> {
    const ormEntities = await this.ormRepository.find({
      where: { userId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });

    return ormEntities.map((entity) => CategoryMapper.toDomain(entity));
  }

  async findByUserIdAndType(userId: string, type: string): Promise<Category[]> {
    const ormEntities = await this.ormRepository.find({
      where: { userId, type },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });

    return ormEntities.map((entity) => CategoryMapper.toDomain(entity));
  }

  async save(category: Category): Promise<Category> {
    const ormEntity = CategoryMapper.toOrm(category);
    const savedEntity = await this.ormRepository.save(ormEntity);
    return CategoryMapper.toDomain(savedEntity);
  }

  async saveMany(categories: Category[], manager?: EntityManager): Promise<Category[]> {
    const repo = manager ? manager.getRepository(CategoryOrmEntity) : this.ormRepository;
    const ormEntities = categories.map((category) => CategoryMapper.toOrm(category));
    const savedEntities = await repo.save(ormEntities);
    return savedEntities.map((entity) => CategoryMapper.toDomain(entity));
  }

  async delete(id: string): Promise<void> {
    await this.ormRepository.delete(id);
  }

  async exists(id: string): Promise<boolean> {
    const count = await this.ormRepository.count({ where: { id } });
    return count > 0;
  }

  async updateSortOrder(categoryIds: string[]): Promise<void> {
    if (categoryIds.length === 0) return;

    // Batch update using a single query with CASE WHEN
    const whenClauses = categoryIds
      .map((_, index) => `WHEN id = $${index + 1} THEN ${index}`)
      .join(' ');

    await this.ormRepository.query(
      `UPDATE "categories" SET "sort_order" = CASE ${whenClauses} END WHERE "id" IN (${categoryIds.map((_, i) => `$${i + 1}`).join(', ')})`,
      categoryIds,
    );
  }
}
