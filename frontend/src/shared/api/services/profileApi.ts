import { http } from '../http';
import type { Profile, WidgetId } from '../database.types';
import { DEFAULT_WIDGET_ORDER } from '@/shared/config/dashboard';

const KNOWN_WIDGETS = new Set<string>(DEFAULT_WIDGET_ORDER);

/** Убранный из приложения виджет остаётся в сохранённых настройках и рисовался бы пустой строкой. */
function knownWidgets(ids: string[]): WidgetId[] {
  return ids.filter((id): id is WidgetId => KNOWN_WIDGETS.has(id));
}

/** Сохранённый порядок без убранных виджетов; новые, которых ещё нет в настройках, — в конце. */
function widgetOrder(saved: string[]): WidgetId[] {
  const order = knownWidgets(saved);
  return [...order, ...DEFAULT_WIDGET_ORDER.filter((id) => !order.includes(id))];
}

// Response type from NestJS backend (camelCase)
interface ProfileResponse {
  id: string;
  name: string | null;
  email: string | null;
  currency: string;
  language: string;
  hasCompletedOnboarding: boolean;
  defaultAccountId: string | null;
  createdAt: string;
  isDemo: boolean;
  demoExpiresAt: string | null;
  dashboardSettings: {
    widgetOrder: string[];
    hiddenWidgets: string[];
    hiddenAccountIds: string[];
    cafeSplitThreshold?: number | null;
  } | null;
  quickActionsHidden: boolean;
  quickActionsHintDismissed: boolean;
  financialMonthStartDay: number;
  notificationHour: number;
  paymentCardNumber: string | null;
}

function transformProfile(profile: ProfileResponse): Profile {
  return {
    id: profile.id,
    name: profile.name,
    email: profile.email,
    currency: profile.currency,
    language: profile.language,
    has_completed_onboarding: profile.hasCompletedOnboarding,
    default_account_id: profile.defaultAccountId,
    created_at: profile.createdAt,
    is_demo: profile.isDemo,
    demo_expires_at: profile.demoExpiresAt,
    dashboard_settings: profile.dashboardSettings
      ? {
          widget_order: widgetOrder(profile.dashboardSettings.widgetOrder),
          hidden_widgets: knownWidgets(profile.dashboardSettings.hiddenWidgets),
          hidden_account_ids: profile.dashboardSettings.hiddenAccountIds,
          cafe_split_threshold: profile.dashboardSettings.cafeSplitThreshold,
        }
      : null,
    quick_actions_hidden: profile.quickActionsHidden,
    quick_actions_hint_dismissed: profile.quickActionsHintDismissed,
    financial_month_start_day: profile.financialMonthStartDay,
    notification_hour: profile.notificationHour,
    payment_card_number: profile.paymentCardNumber ?? null,
  };
}

export const profileApi = {
  async getById(_userId: string): Promise<Profile | null> {
    try {
      // Backend gets userId from JWT token
      const data = await http.get<ProfileResponse>('/profiles/me');
      return transformProfile(data);
    } catch {
      return null;
    }
  },

  async getOrCreate(_userId: string): Promise<Profile> {
    // Backend gets userId from JWT token
    const data = await http.post<ProfileResponse>('/profiles/get-or-create', {});
    return transformProfile(data);
  },

  async update(_userId: string, updates: Partial<Profile>): Promise<Profile> {
    // Backend gets userId from JWT token
    // Only send fields that UpdateProfileDto accepts
    const data = await http.patch<ProfileResponse>('/profiles/me', {
      name: updates.name,
      currency: updates.currency,
      language: updates.language,
      hasCompletedOnboarding: updates.has_completed_onboarding,
      defaultAccountId: updates.default_account_id,
      dashboardSettings: updates.dashboard_settings
        ? {
            widgetOrder: updates.dashboard_settings.widget_order,
            hiddenWidgets: updates.dashboard_settings.hidden_widgets,
            hiddenAccountIds: updates.dashboard_settings.hidden_account_ids,
            cafeSplitThreshold: updates.dashboard_settings.cafe_split_threshold,
          }
        : updates.dashboard_settings,
      quickActionsHidden: updates.quick_actions_hidden,
      quickActionsHintDismissed: updates.quick_actions_hint_dismissed,
      financialMonthStartDay: updates.financial_month_start_day,
      notificationHour: updates.notification_hour,
      paymentCardNumber: updates.payment_card_number,
    });
    return transformProfile(data);
  },
};
