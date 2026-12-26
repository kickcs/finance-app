import { Test, type TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { UpdateProfileHandler } from './update-profile.handler';
import { UpdateProfileCommand } from './update-profile.command';
import { PROFILE_REPOSITORY } from '../../../domain/repositories/profile.repository.interface';
import { DomainEventPublisher } from '../../../../../shared';
import { Profile, Email } from '../../../domain';
import type { DashboardSettings } from '../../../domain/entities/profile.entity';

describe('UpdateProfileHandler', () => {
  let handler: UpdateProfileHandler;
  const mockRepository = {
    findById: jest.fn(),
    findByEmail: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
    exists: jest.fn(),
    existsByEmail: jest.fn(),
  };
  const mockEventPublisher = {
    publishEvents: jest.fn(),
    publishEventsFromMultiple: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateProfileHandler,
        { provide: PROFILE_REPOSITORY, useValue: mockRepository },
        { provide: DomainEventPublisher, useValue: mockEventPublisher },
      ],
    }).compile();

    handler = module.get<UpdateProfileHandler>(UpdateProfileHandler);
    jest.clearAllMocks();
  });

  function createProfile(): Profile {
    return Profile.reconstitute({
      id: 'user-1',
      email: Email.create('user@test.com'),
      name: 'John',
      password: null,
      currency: 'USD',
      language: 'ru',
      hasCompletedOnboarding: false,
      defaultAccountId: null,
      isDemo: false,
      demoExpiresAt: null,
      refreshToken: null,
      dashboardSettings: null,
      quickActionsHidden: false,
      quickActionsHintDismissed: false,
      financialMonthStartDay: 1,
      timezone: 'Asia/Tashkent',
      notificationHour: 12,
      createdAt: new Date('2024-01-01'),
      paymentCardNumber: null,
    });
  }

  it('should update profile name and return the response', async () => {
    const profile = createProfile();
    mockRepository.findById.mockResolvedValue(profile);
    mockRepository.save.mockImplementation((p) => Promise.resolve(p));
    mockEventPublisher.publishEvents.mockResolvedValue(undefined);

    const command = new UpdateProfileCommand('user-1', { name: 'Jane' });
    const result = await handler.execute(command);

    expect(result.name).toBe('Jane');
    expect(result.id).toBe('user-1');
    expect(result.email).toBe('user@test.com');
    expect(mockRepository.findById).toHaveBeenCalledWith('user-1');
    expect(mockRepository.save).toHaveBeenCalled();
    expect(mockEventPublisher.publishEvents).toHaveBeenCalled();
  });

  it('updates language and returns it in the response', async () => {
    const profile = createProfile();
    mockRepository.findById.mockResolvedValue(profile);
    mockRepository.save.mockImplementation((p) => Promise.resolve(p));
    mockEventPublisher.publishEvents.mockResolvedValue(undefined);

    const command = new UpdateProfileCommand('user-1', { language: 'en' });
    const result = await handler.execute(command);

    expect(result.language).toBe('en');
  });

  it('should update hasCompletedOnboarding', async () => {
    const profile = createProfile();
    mockRepository.findById.mockResolvedValue(profile);
    mockRepository.save.mockImplementation((p) => Promise.resolve(p));
    mockEventPublisher.publishEvents.mockResolvedValue(undefined);

    const command = new UpdateProfileCommand('user-1', { hasCompletedOnboarding: true });
    const result = await handler.execute(command);

    expect(result.hasCompletedOnboarding).toBe(true);
  });

  it('should update defaultAccountId', async () => {
    const profile = createProfile();
    mockRepository.findById.mockResolvedValue(profile);
    mockRepository.save.mockImplementation((p) => Promise.resolve(p));
    mockEventPublisher.publishEvents.mockResolvedValue(undefined);

    const command = new UpdateProfileCommand('user-1', { defaultAccountId: 'acc-1' });
    const result = await handler.execute(command);

    expect(result.defaultAccountId).toBe('acc-1');
  });

  it('should update multiple fields at once', async () => {
    const profile = createProfile();
    mockRepository.findById.mockResolvedValue(profile);
    mockRepository.save.mockImplementation((p) => Promise.resolve(p));
    mockEventPublisher.publishEvents.mockResolvedValue(undefined);

    const command = new UpdateProfileCommand('user-1', {
      name: 'Updated',
      currency: 'GBP',
      quickActionsHidden: true,
    });
    const result = await handler.execute(command);

    expect(result.name).toBe('Updated');
    expect(result.currency).toBe('GBP');
    expect(result.quickActionsHidden).toBe(true);
  });

  describe('порог вопроса про кафе', () => {
    const widgets = {
      widgetOrder: ['accounts' as const],
      hiddenWidgets: [],
      hiddenAccountIds: ['acc-1'],
    };

    async function saveSettings(profile: Profile, dashboardSettings: DashboardSettings | null) {
      mockRepository.findById.mockResolvedValue(profile);
      mockRepository.save.mockImplementation((p) => Promise.resolve(p));
      const command = new UpdateProfileCommand('user-1', { dashboardSettings });
      return (await handler.execute(command)).dashboardSettings;
    }

    it('сохраняется и возвращается в ответе', async () => {
      const saved = await saveSettings(createProfile(), { ...widgets, cafeSplitThreshold: 200000 });

      expect(saved).toEqual({ ...widgets, cafeSplitThreshold: 200000 });
    });

    it.each([200000, null])(
      'старый клиент без этого поля не стирает значение %s',
      async (cafeSplitThreshold) => {
        const profile = createProfile();
        await saveSettings(profile, { ...widgets, cafeSplitThreshold });

        const saved = await saveSettings(profile, { ...widgets, hiddenAccountIds: [] });

        expect(saved).toEqual({ ...widgets, hiddenAccountIds: [], cafeSplitThreshold });
      },
    );

    it('«Не спрашивать» заменяет прежний порог', async () => {
      const profile = createProfile();
      await saveSettings(profile, { ...widgets, cafeSplitThreshold: 200000 });

      const saved = await saveSettings(profile, { ...widgets, cafeSplitThreshold: null });

      expect(saved?.cafeSplitThreshold).toBeNull();
    });
  });

  it('should throw NotFoundException when profile not found', async () => {
    mockRepository.findById.mockResolvedValue(null);

    const command = new UpdateProfileCommand('nonexistent', { name: 'Test' });

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
    await expect(handler.execute(command)).rejects.toThrow('Profile not found');
    expect(mockRepository.save).not.toHaveBeenCalled();
  });

  it('should return full profile response shape', async () => {
    const profile = createProfile();
    mockRepository.findById.mockResolvedValue(profile);
    mockRepository.save.mockImplementation((p) => Promise.resolve(p));
    mockEventPublisher.publishEvents.mockResolvedValue(undefined);

    const command = new UpdateProfileCommand('user-1', {});
    const result = await handler.execute(command);

    expect(result).toEqual({
      id: 'user-1',
      email: 'user@test.com',
      name: 'John',
      currency: 'USD',
      language: 'ru',
      hasCompletedOnboarding: false,
      defaultAccountId: null,
      isDemo: false,
      demoExpiresAt: null,
      dashboardSettings: null,
      quickActionsHidden: false,
      quickActionsHintDismissed: false,
      financialMonthStartDay: 1,
      timezone: 'Asia/Tashkent',
      notificationHour: 12,
      paymentCardNumber: null,
      createdAt: new Date('2024-01-01'),
    });
  });
});
