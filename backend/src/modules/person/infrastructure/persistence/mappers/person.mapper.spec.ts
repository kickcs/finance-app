import { PersonMapper } from './person.mapper';
import { PersonOrmEntity } from '../typeorm/person.orm-entity';

describe('PersonMapper', () => {
  describe('roundtrip', () => {
    it('should preserve data through toDomain -> toOrm', () => {
      const orm = new PersonOrmEntity();
      orm.id = 'p-1';
      orm.userId = 'user-1';
      orm.name = 'Test';
      orm.color = '#AABBCC';
      orm.createdAt = new Date('2024-03-15');
      orm.updatedAt = new Date('2024-07-20');

      const domain = PersonMapper.toDomain(orm);
      const roundtripped = PersonMapper.toOrm(domain);

      expect(roundtripped.id).toBe(orm.id);
      expect(roundtripped.userId).toBe(orm.userId);
      expect(roundtripped.name).toBe(orm.name);
      expect(roundtripped.color).toBe(orm.color);
      expect(roundtripped.createdAt).toEqual(orm.createdAt);
      expect(roundtripped.updatedAt).toEqual(orm.updatedAt);
    });
  });
});
