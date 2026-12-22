import { GoalMapper } from './goal.mapper';
import { Goal } from '../../../domain/aggregates/goal';
import { GoalOrmEntity } from '../typeorm/goal.orm-entity';

describe('GoalMapper', () => {
  describe('toDomain', () => {
    it('should handle string decimal values from database', () => {
      const ormEntity = new GoalOrmEntity();
      ormEntity.id = 'goal-1';
      ormEntity.userId = 'user-1';
      ormEntity.name = 'Test';
      ormEntity.targetAmount = '15000.50' as unknown as number;
      ormEntity.currentAmount = '3000.25' as unknown as number;
      ormEntity.deadline = null;
      ormEntity.icon = 'star';
      ormEntity.color = '#000';
      ormEntity.createdAt = new Date();

      const goal = GoalMapper.toDomain(ormEntity);

      expect(goal.targetAmount).toBe(15000.5);
      expect(goal.currentAmount).toBe(3000.25);
    });

    it('should handle null deadline', () => {
      const ormEntity = new GoalOrmEntity();
      ormEntity.id = 'goal-1';
      ormEntity.userId = 'user-1';
      ormEntity.name = 'No Deadline';
      ormEntity.targetAmount = 5000 as unknown as number;
      ormEntity.currentAmount = 0 as unknown as number;
      ormEntity.deadline = null;
      ormEntity.icon = 'star';
      ormEntity.color = '#FFF';
      ormEntity.createdAt = new Date();

      const goal = GoalMapper.toDomain(ormEntity);

      expect(goal.deadline).toBeNull();
    });
  });

  describe('toOrm', () => {
    it('should handle goal without deadline', () => {
      const goal = Goal.create('goal-1', 'user-1', 'Fund', 5000, 'piggy', '#00FF00');

      const ormEntity = GoalMapper.toOrm(goal);

      expect(ormEntity.deadline).toBeNull();
    });
  });

  describe('roundtrip', () => {
    it('should preserve data through toDomain -> toOrm cycle', () => {
      const original = new GoalOrmEntity();
      original.id = 'goal-1';
      original.userId = 'user-1';
      original.name = 'Roundtrip';
      original.targetAmount = 99999;
      original.currentAmount = 12345;
      original.deadline = new Date('2027-06-15');
      original.icon = 'trophy';
      original.color = '#ABCDEF';
      original.createdAt = new Date('2025-01-01');

      const domain = GoalMapper.toDomain(original);
      const result = GoalMapper.toOrm(domain);

      expect(result.id).toBe(original.id);
      expect(result.userId).toBe(original.userId);
      expect(result.name).toBe(original.name);
      expect(result.targetAmount).toBe(Number(original.targetAmount));
      expect(result.currentAmount).toBe(Number(original.currentAmount));
      expect(result.deadline).toEqual(original.deadline);
      expect(result.icon).toBe(original.icon);
      expect(result.color).toBe(original.color);
    });
  });
});
