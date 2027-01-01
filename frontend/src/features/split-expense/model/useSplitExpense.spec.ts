import { describe, it, expect, afterEach } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders } from '@/test/test-utils';
import { useSplitExpense } from './useSplitExpense';

// ── Helpers ────────────────────────────────────────────────────────────────

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

function mountComposable(totalAmount = 90000, currency = 'UZS') {
  const totalRef = ref(totalAmount);
  let result!: ReturnType<typeof useSplitExpense>;
  const Stub = defineComponent({
    setup() {
      result = useSplitExpense(
        () => totalRef.value,
        () => currency,
      );
      return () => h('div');
    },
  });
  currentWrapper = renderWithProviders(Stub);
  return { result, totalRef };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('useSplitExpense', () => {
  afterEach(async () => {
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  // ── Initial state ──────────────────────────────────────────────────────

  describe('initial state', () => {
    it('starts with enabled=false, method=equal, isIncluded=true', () => {
      const { result } = mountComposable();
      expect(result.splitData.value.enabled).toBe(false);
      expect(result.splitData.value.method).toBe('equal');
      expect(result.splitData.value.isIncluded).toBe(true);
      expect(result.splitData.value.participants).toHaveLength(0);
    });

    it('isValid is true when not enabled', () => {
      const { result } = mountComposable();
      expect(result.isValid.value).toBe(true);
    });

    it('totalToReturn is 0 with no participants', () => {
      const { result } = mountComposable();
      expect(result.totalToReturn.value).toBe(0);
    });
  });

  // ── setEnabled ────────────────────────────────────────────────────────

  describe('setEnabled', () => {
    it('enables split and sets myShare to totalAmount when no participants', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      expect(result.splitData.value.enabled).toBe(true);
      expect(result.splitData.value.myShare).toBe(90000);
    });

    it('isValid stays true when enabled with no participants (treated as no split)', () => {
      const { result } = mountComposable();
      result.setEnabled(true);
      // No participants → split treated as "not active" → isValid is true
      expect(result.isValid.value).toBe(true);
    });
  });

  // ── addParticipant ────────────────────────────────────────────────────

  describe('addParticipant', () => {
    it('adds a participant with the given name', () => {
      const { result } = mountComposable();
      result.addParticipant('Алексей');
      expect(result.splitData.value.participants).toHaveLength(1);
      expect(result.splitData.value.participants[0].personName).toBe('Алексей');
    });

    it('trims whitespace from participant name', () => {
      const { result } = mountComposable();
      result.addParticipant('  Мария  ');
      expect(result.splitData.value.participants[0].personName).toBe('Мария');
    });

    it('ignores empty name', () => {
      const { result } = mountComposable();
      result.addParticipant('');
      result.addParticipant('   ');
      expect(result.splitData.value.participants).toHaveLength(0);
    });

    it('assigns unique ids to each participant', () => {
      const { result } = mountComposable();
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      const ids = result.splitData.value.participants.map((p) => p.id);
      expect(new Set(ids).size).toBe(2);
    });
  });

  // ── removeParticipant ─────────────────────────────────────────────────

  describe('removeParticipant', () => {
    it('removes participant by id', () => {
      const { result } = mountComposable();
      result.addParticipant('Алексей');
      const id = result.splitData.value.participants[0].id;
      result.removeParticipant(id);
      expect(result.splitData.value.participants).toHaveLength(0);
    });

    it('does nothing for unknown id', () => {
      const { result } = mountComposable();
      result.addParticipant('Алексей');
      result.removeParticipant('non-existent-id');
      expect(result.splitData.value.participants).toHaveLength(1);
    });
  });

  // ── Equal split ────────────────────────────────────────────────────────

  describe('equal split', () => {
    it('distributes total equally when I am included', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      // 3 people (me + 2) → 30000 each
      expect(result.splitData.value.myShare).toBe(30000);
      result.splitData.value.participants.forEach((p) => {
        expect(p.amount).toBe(30000);
      });
    });

    const amounts = (result: ReturnType<typeof useSplitExpense>) =>
      result.splitData.value.participants.map((p) => p.amount);

    it('остаток от деления — мне', () => {
      const { result } = mountComposable(10001);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      expect(amounts(result)).toEqual([3333, 3333]);
      expect(result.splitData.value.myShare).toBe(3335);
    });

    it('я не участвую: остаток — первому участнику', () => {
      const { result } = mountComposable(10000);
      result.setEnabled(true);
      ['А', 'Б', 'В'].forEach((name) => result.addParticipant(name));
      result.setIsIncluded(false);
      expect(amounts(result)).toEqual([3334, 3333, 3333]);
    });

    it('в долларах делит до центов', () => {
      const { result } = mountComposable(25.5, 'USD');
      result.setEnabled(true);
      result.addParticipant('Алексей');
      expect(amounts(result)).toEqual([12.75]);
      expect(result.splitData.value.myShare).toBe(12.75);
    });

    it('excludes me when isIncluded=false', () => {
      const { result } = mountComposable(60000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      result.setIsIncluded(false);
      // 2 people (not me) → 30000 each
      expect(result.splitData.value.myShare).toBe(0);
      expect(result.splitData.value.participants[0].amount).toBe(30000);
      expect(result.splitData.value.participants[1].amount).toBe(30000);
    });

    it('recalculates when a participant is removed', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      // 3 people: 30000 each
      const id = result.splitData.value.participants[1].id;
      result.removeParticipant(id);
      // Now 2 people: 45000 each
      expect(result.splitData.value.myShare).toBe(45000);
      expect(result.splitData.value.participants[0].amount).toBe(45000);
    });

    it('recalculates when totalAmount changes', async () => {
      const { result, totalRef } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      // 2 people (me + 1): 45000 each
      expect(result.splitData.value.myShare).toBe(45000);

      totalRef.value = 60000;
      await flushPromises();

      // After amount change: 30000 each
      expect(result.splitData.value.myShare).toBe(30000);
    });
  });

  // ── Custom split ───────────────────────────────────────────────────────

  describe('custom split', () => {
    it('auto-calculates myShare as remainder in custom mode', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, 40000);
      // myShare = 90000 - 40000 = 50000
      expect(result.splitData.value.myShare).toBe(50000);
    });

    it('clamps negative participant amount to 0', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, -500);
      expect(result.splitData.value.participants[0].amount).toBe(0);
    });

    it('clamps negative myShare to 0 when friends total exceeds totalAmount', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, 100000); // more than total
      // myShare would be negative → clamped to 0
      expect(result.splitData.value.myShare).toBe(0);
    });
  });

  // ── isValid and validationError ────────────────────────────────────────

  describe('isValid and validationError', () => {
    it('isValid is true when split equals total (equal mode)', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      // 3 people: 30000 each → total 90000 ✓
      expect(result.isValid.value).toBe(true);
      expect(result.validationError.value).toBeNull();
    });

    it('isValid is false when split does not equal total', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, 20000);
      // myShare = 70000, total = 90000 ✓ (auto-calc)
      // Actually myShare auto-recalculates to 70000 so it should be valid
      // Let's set explicitly to be unbalanced:
      result.setMyShare(30000); // 30000 + 20000 = 50000 ≠ 90000
      expect(result.isValid.value).toBe(false);
    });

    it('validationError shows undistributed amount when total > split', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, 10000);
      result.setMyShare(10000); // 20000 < 90000
      expect(result.validationError.value).toMatch(/не распределено/i);
    });

    it('validationError shows excess amount when split > total', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, 80000);
      result.setMyShare(80000); // 160000 > 90000
      expect(result.validationError.value).toMatch(/превышение/i);
    });

    it('доли больше расхода хотя бы на единицу — уже ошибка', () => {
      const { result } = mountComposable(100);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      result.updateParticipantAmount(result.splitData.value.participants[0].id, 101);
      expect(result.isValid.value).toBe(false);
      expect(result.validationError.value).toMatch(/превышение/i);
    });

    it('расход в криптовалюте не делится', () => {
      const { result } = mountComposable(0.5, 'CG:BITCOIN');
      result.setEnabled(true);
      expect(result.isValid.value).toBe(true);
      result.addParticipant('Алексей');
      expect(result.validationError.value).toBe('Расход в криптовалюте разделить нельзя');
    });
  });

  describe('shares', () => {
    it('участники с долгом; без разделения и с нулём — никого', () => {
      const { result } = mountComposable(90000);
      result.addParticipant('Алексей');
      expect(result.shares.value).toEqual([]);

      result.setEnabled(true);
      result.addParticipant('Мария');
      result.setMethod('custom');
      const [alexey, maria] = result.splitData.value.participants;
      result.updateParticipantAmount(alexey.id, 90000);
      result.updateParticipantAmount(maria.id, 0);
      expect(result.shares.value).toEqual([{ person_name: 'Алексей', amount: 90000 }]);
    });
  });

  // ── setMyShare ─────────────────────────────────────────────────────────

  describe('setMyShare', () => {
    it('updates myShare directly', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.setMyShare(45000);
      expect(result.splitData.value.myShare).toBe(45000);
    });

    it('clamps negative myShare to 0', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.setMyShare(-1000);
      expect(result.splitData.value.myShare).toBe(0);
    });
  });

  // ── setMethod ─────────────────────────────────────────────────────────

  describe('setMethod', () => {
    it('switching to equal recalculates shares', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.setMethod('custom');
      const id = result.splitData.value.participants[0].id;
      result.updateParticipantAmount(id, 99999); // garbage value
      result.setMethod('equal');
      // Should recalculate to 45000 each
      expect(result.splitData.value.myShare).toBe(45000);
      expect(result.splitData.value.participants[0].amount).toBe(45000);
    });
  });

  // ── reset ─────────────────────────────────────────────────────────────

  describe('reset', () => {
    it('resets to initial state', () => {
      const { result } = mountComposable(90000);
      result.setEnabled(true);
      result.addParticipant('Алексей');
      result.addParticipant('Мария');
      result.reset();

      expect(result.splitData.value.enabled).toBe(false);
      expect(result.splitData.value.participants).toHaveLength(0);
      expect(result.splitData.value.myShare).toBe(0);
      expect(result.splitData.value.method).toBe('equal');
      expect(result.splitData.value.isIncluded).toBe(true);
    });
  });
});
