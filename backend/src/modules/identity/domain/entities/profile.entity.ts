import { AggregateRoot } from '../../../../shared/domain/base';
import type { Email } from '../value-objects/email.vo';
import { Password } from '../value-objects/password.vo';
import { ProfileCreatedEvent } from '../events/profile-created.event';
import { ProfileUpdatedEvent } from '../events/profile-updated.event';

const DEFAULT_NOTIFICATION_HOUR = 12;

export type WidgetId =
  | 'quick_actions'
  | 'accounts'
  | 'budget'
  | 'top_expenses'
  | 'transactions'
  | 'debts'
  | 'subscriptions'
  | 'portfolio';

export interface DashboardSettings {
  widgetOrder: WidgetId[];
  hiddenWidgets: WidgetId[];
  hiddenAccountIds: string[];
  cafeSplitThreshold?: number | null;
}

export interface ProfileProps {
  id: string;
  email: Email | null;
  name: string | null;
  password: Password | null;
  currency: string;
  language: string;
  hasCompletedOnboarding: boolean;
  defaultAccountId: string | null;
  isDemo: boolean;
  demoExpiresAt: Date | null;
  refreshToken: string | null;
  dashboardSettings: DashboardSettings | null;
  quickActionsHidden: boolean;
  quickActionsHintDismissed: boolean;
  financialMonthStartDay: number;
  timezone: string;
  notificationHour: number;
  /** Номер карты для переводов — только цифры, попадает в шаринг долгов. */
  paymentCardNumber: string | null;
  createdAt: Date;
}

/**
 * Profile Aggregate Root
 * Represents a user profile in the system
 */
export class Profile extends AggregateRoot<string> {
  private _email: Email | null;
  private _name: string | null;
  private _password: Password | null;
  private _currency: string;
  private _language: string;
  private _hasCompletedOnboarding: boolean;
  private _defaultAccountId: string | null;
  private _isDemo: boolean;
  private _demoExpiresAt: Date | null;
  private _refreshToken: string | null;
  private _dashboardSettings: DashboardSettings | null;
  private _quickActionsHidden: boolean;
  private _quickActionsHintDismissed: boolean;
  private _financialMonthStartDay: number;
  private _timezone: string;
  private _notificationHour: number;
  private _paymentCardNumber: string | null;
  private _createdAt: Date;

  private constructor(props: ProfileProps) {
    super(props.id);
    this._email = props.email;
    this._name = props.name;
    this._password = props.password;
    this._currency = props.currency;
    this._language = props.language;
    this._hasCompletedOnboarding = props.hasCompletedOnboarding;
    this._defaultAccountId = props.defaultAccountId;
    this._isDemo = props.isDemo;
    this._demoExpiresAt = props.demoExpiresAt;
    this._refreshToken = props.refreshToken;
    this._dashboardSettings = props.dashboardSettings;
    this._quickActionsHidden = props.quickActionsHidden;
    this._quickActionsHintDismissed = props.quickActionsHintDismissed;
    this._financialMonthStartDay = props.financialMonthStartDay;
    this._timezone = props.timezone;
    this._notificationHour = props.notificationHour;
    this._paymentCardNumber = props.paymentCardNumber;
    this._createdAt = props.createdAt;
  }

  /**
   * Create a new registered profile
   */
  static createRegistered(
    id: string,
    email: Email,
    name: string | null,
    hashedPassword: string,
    currency: string = 'RUB',
    language: string = 'ru',
  ): Profile {
    const profile = new Profile({
      id,
      email,
      name,
      password: Password.fromHash(hashedPassword),
      currency,
      language,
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
      notificationHour: DEFAULT_NOTIFICATION_HOUR,
      paymentCardNumber: null,
      createdAt: new Date(),
    });

    profile.addDomainEvent(new ProfileCreatedEvent(id, email.value, false));

    return profile;
  }

  /**
   * Create an anonymous demo profile
   * Note: hasCompletedOnboarding starts as false and is set to true
   * after demo data is initialized by DemoInitializationService
   */
  static createDemo(id: string, expiresAt: Date): Profile {
    const profile = new Profile({
      id,
      email: null,
      name: 'Demo User',
      password: null,
      currency: 'UZS', // UZS is the default currency for demo accounts
      language: 'ru',
      hasCompletedOnboarding: false,
      defaultAccountId: null,
      isDemo: true,
      demoExpiresAt: expiresAt,
      refreshToken: null,
      dashboardSettings: null,
      quickActionsHidden: false,
      quickActionsHintDismissed: false,
      financialMonthStartDay: 1,
      timezone: 'Asia/Tashkent',
      notificationHour: DEFAULT_NOTIFICATION_HOUR,
      paymentCardNumber: null,
      createdAt: new Date(),
    });

    profile.addDomainEvent(new ProfileCreatedEvent(id, null, true));

    return profile;
  }

  /**
   * Reconstitute profile from persistence
   */
  static reconstitute(props: ProfileProps): Profile {
    return new Profile(props);
  }

  // Getters
  get email(): Email | null {
    return this._email;
  }

  get emailValue(): string | null {
    return this._email?.value ?? null;
  }

  get name(): string | null {
    return this._name;
  }

  get password(): Password | null {
    return this._password;
  }

  get currency(): string {
    return this._currency;
  }

  get language(): string {
    return this._language;
  }

  get hasCompletedOnboarding(): boolean {
    return this._hasCompletedOnboarding;
  }

  get defaultAccountId(): string | null {
    return this._defaultAccountId;
  }

  get isDemo(): boolean {
    return this._isDemo;
  }

  get demoExpiresAt(): Date | null {
    return this._demoExpiresAt;
  }

  get refreshToken(): string | null {
    return this._refreshToken;
  }

  get dashboardSettings(): DashboardSettings | null {
    return this._dashboardSettings;
  }

  get quickActionsHidden(): boolean {
    return this._quickActionsHidden;
  }

  get quickActionsHintDismissed(): boolean {
    return this._quickActionsHintDismissed;
  }

  get financialMonthStartDay(): number {
    return this._financialMonthStartDay;
  }

  get timezone(): string {
    return this._timezone;
  }

  get notificationHour(): number {
    return this._notificationHour;
  }

  get paymentCardNumber(): string | null {
    return this._paymentCardNumber;
  }

  get createdAt(): Date {
    return this._createdAt;
  }

  setNotificationHour(hour: number): void {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      throw new Error('notificationHour must be an integer between 0 and 23');
    }
    this._notificationHour = hour;
  }

  /**
   * Карта хранится голыми цифрами: пробелы и дефисы — дело показа, а на входе
   * они приходят по-разному и ломали бы сравнение с уже сохранённым номером.
   */
  setPaymentCardNumber(value: string | null): void {
    if (value === null || value.trim() === '') {
      this._paymentCardNumber = null;
      return;
    }

    const digits = value.replace(/\D/g, '');
    if (!/^\d{12,19}$/.test(digits)) {
      throw new Error('paymentCardNumber must contain between 12 and 19 digits');
    }
    this._paymentCardNumber = digits;
  }

  // Behaviors
  updateProfile(data: {
    name?: string;
    currency?: string;
    language?: string;
    hasCompletedOnboarding?: boolean;
    defaultAccountId?: string | null;
    dashboardSettings?: DashboardSettings | null;
    quickActionsHidden?: boolean;
    quickActionsHintDismissed?: boolean;
    financialMonthStartDay?: number;
    timezone?: string;
    notificationHour?: number;
    paymentCardNumber?: string | null;
  }): void {
    const changes: Record<string, unknown> = {};

    if (data.name !== undefined) {
      this._name = data.name;
      changes.name = data.name;
    }

    if (data.currency !== undefined) {
      this._currency = data.currency;
      changes.currency = data.currency;
    }

    if (data.language !== undefined) {
      this._language = data.language;
      changes.language = data.language;
    }

    if (data.hasCompletedOnboarding !== undefined) {
      this._hasCompletedOnboarding = data.hasCompletedOnboarding;
      changes.hasCompletedOnboarding = data.hasCompletedOnboarding;
    }

    if (data.defaultAccountId !== undefined) {
      this._defaultAccountId = data.defaultAccountId;
      changes.defaultAccountId = data.defaultAccountId;
    }

    if (data.dashboardSettings !== undefined) {
      this._dashboardSettings = this.mergeDashboardSettings(data.dashboardSettings);
      changes.dashboardSettings = this._dashboardSettings;
    }

    if (data.quickActionsHidden !== undefined) {
      this._quickActionsHidden = data.quickActionsHidden;
      changes.quickActionsHidden = data.quickActionsHidden;
    }

    if (data.quickActionsHintDismissed !== undefined) {
      this._quickActionsHintDismissed = data.quickActionsHintDismissed;
      changes.quickActionsHintDismissed = data.quickActionsHintDismissed;
    }

    if (data.financialMonthStartDay !== undefined) {
      this._financialMonthStartDay = data.financialMonthStartDay;
      changes.financialMonthStartDay = data.financialMonthStartDay;
    }

    if (data.timezone !== undefined) {
      this._timezone = data.timezone;
      changes.timezone = data.timezone;
    }

    if (data.notificationHour !== undefined) {
      this.setNotificationHour(data.notificationHour);
      changes.notificationHour = data.notificationHour;
    }

    if (data.paymentCardNumber !== undefined) {
      this.setPaymentCardNumber(data.paymentCardNumber);
      // В событие уходит только хвост номера: подписчики видят факт смены карты,
      // а сам номер незачем разносить по шине и логам.
      changes.paymentCardNumber = this._paymentCardNumber
        ? `••${this._paymentCardNumber.slice(-4)}`
        : null;
    }

    if (Object.keys(changes).length > 0) {
      this.addDomainEvent(new ProfileUpdatedEvent(this.id, changes));
    }
  }

  private mergeDashboardSettings(next: DashboardSettings | null): DashboardSettings | null {
    const savedThreshold = this._dashboardSettings?.cafeSplitThreshold;
    if (!next || next.cafeSplitThreshold !== undefined || savedThreshold === undefined) {
      return next;
    }
    return { ...next, cafeSplitThreshold: savedThreshold };
  }

  setRefreshToken(token: string | null): void {
    this._refreshToken = token;
  }

  isExpired(): boolean {
    if (!this._isDemo || !this._demoExpiresAt) {
      return false;
    }
    return new Date() > this._demoExpiresAt;
  }
}
