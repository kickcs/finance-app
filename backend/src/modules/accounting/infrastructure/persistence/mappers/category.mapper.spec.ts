import { CategoryMapper } from './category.mapper';
import { CategoryOrmEntity } from '../typeorm/category.orm-entity';

describe('CategoryMapper', () => {
  describe('toDomain', () => {
    it('should map income category', () => {
      const orm = new CategoryOrmEntity();
      orm.id = 'cat-2';
      orm.userId = 'user-1';
      orm.name = 'Salary';
      orm.icon = 'work';
      orm.color = '#00FF00';
      orm.type = 'income';
      orm.sortOrder = 0;
      orm.isFrequent = false;
      orm.createdAt = new Date();

      const domain = CategoryMapper.toDomain(orm);
      expect(domain.typeValue).toBe('income');
      expect(domain.isFrequent).toBe(false);
    });
  });

  describe('round-trip', () => {
    it('should preserve data through toDomain -> toOrm', () => {
      const originalOrm = new CategoryOrmEntity();
      originalOrm.id = 'cat-1';
      originalOrm.userId = 'user-1';
      originalOrm.name = 'Transport';
      originalOrm.icon = 'bus';
      originalOrm.color = '#123456';
      originalOrm.type = 'expense';
      originalOrm.sortOrder = 5;
      originalOrm.isFrequent = false;
      originalOrm.createdAt = new Date('2026-02-15');

      const domain = CategoryMapper.toDomain(originalOrm);
      const resultOrm = CategoryMapper.toOrm(domain);

      expect(resultOrm.id).toBe(originalOrm.id);
      expect(resultOrm.userId).toBe(originalOrm.userId);
      expect(resultOrm.name).toBe(originalOrm.name);
      expect(resultOrm.icon).toBe(originalOrm.icon);
      expect(resultOrm.color).toBe(originalOrm.color);
      expect(resultOrm.type).toBe(originalOrm.type);
      expect(resultOrm.sortOrder).toBe(originalOrm.sortOrder);
      expect(resultOrm.isFrequent).toBe(originalOrm.isFrequent);
    });
  });
});
