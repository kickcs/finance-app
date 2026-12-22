import { QuickActionMapper } from './quick-action.mapper';
import { QuickActionOrmEntity } from '../typeorm/quick-action.orm-entity';

describe('QuickActionMapper', () => {
  const now = new Date('2026-03-20T12:00:00Z');

  describe('round-trip', () => {
    it('should preserve data through toDomain -> toOrm', () => {
      const originalOrm = new QuickActionOrmEntity();
      originalOrm.id = 'qa-1';
      originalOrm.userId = 'user-1';
      originalOrm.categoryId = 'cat-transport';
      originalOrm.accountId = 'acc-2';
      originalOrm.label = 'Bus fare';
      originalOrm.position = 0;
      originalOrm.createdAt = now;
      originalOrm.updatedAt = now;

      const domain = QuickActionMapper.toDomain(originalOrm);
      const resultOrm = QuickActionMapper.toOrm(domain);

      expect(resultOrm.id).toBe(originalOrm.id);
      expect(resultOrm.userId).toBe(originalOrm.userId);
      expect(resultOrm.categoryId).toBe(originalOrm.categoryId);
      expect(resultOrm.accountId).toBe(originalOrm.accountId);
      expect(resultOrm.label).toBe(originalOrm.label);
      expect(resultOrm.position).toBe(originalOrm.position);
    });
  });
});
