import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import { getApiEndpoint } from '@/config/api';
import {
  getProfileStrings,
  ProfileMenuStrings,
  SupportedLang,
} from '@/data/profileMenuTranslations';

export type ThemeMode = 'light' | 'dark' | 'system';
export type PlanId = 'free' | 'pro' | 'enterprise';

export interface MockAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  photoUrl: string;
  role: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  time: string;
  read: boolean;
}

export interface NotificationPrefs {
  emailAlerts: boolean;
  interviewReminders: boolean;
  weeklyDigest: boolean;
  marketingUpdates: boolean;
}

export interface PaymentTransaction {
  id?: string;
  invoice_number: string;
  plan: PlanId;
  amount: number;
  currency: string;
  status: string;
  payment_method?: string;
  created_at: string;
}

interface StoredState {
  accounts: MockAccount[];
  activeAccountId: string;
  theme: ThemeMode;
  notifications: NotificationItem[];
  notificationPrefs: NotificationPrefs;
}

const STORAGE_PREFIX = 'interview_vault_profile_v2_';

const DEFAULT_PREFS: NotificationPrefs = {
  emailAlerts: true,
  interviewReminders: true,
  weeklyDigest: true,
  marketingUpdates: false,
};

export const PLAN_CATALOG: Array<{ id: PlanId; name: string; price: string }> = [
  { id: 'free', name: 'Free', price: '$0' },
  { id: 'pro', name: 'Pro', price: '$12' },
  { id: 'enterprise', name: 'Enterprise', price: '$29' },
];

function getStorageKey(userId?: string): string {
  return `${STORAGE_PREFIX}${userId || 'guest'}`;
}

function createDefaultState(): StoredState {
  return {
    accounts: [],
    activeAccountId: '',
    theme: 'light',
    notifications: [],
    notificationPrefs: DEFAULT_PREFS,
  };
}

function loadUserState(userId?: string): StoredState {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredState>;
      return {
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        activeAccountId: parsed.activeAccountId || '',
        theme: parsed.theme === 'dark' || parsed.theme === 'system' ? parsed.theme : 'light',
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        notificationPrefs: {
          ...DEFAULT_PREFS,
          ...(parsed.notificationPrefs || {}),
        },
      };
    }
  } catch {
    // Ignore corrupted storage and start clean.
  }
  return createDefaultState();
}

interface ProfileMenuContextType {
  accounts: MockAccount[];
  activeAccount: MockAccount;
  theme: ThemeMode;
  plan: PlanId;
  transactions: PaymentTransaction[];
  billingLoading: boolean;
  billingTableReady: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  notificationPrefs: NotificationPrefs;
  lang: SupportedLang;
  strings: ProfileMenuStrings;
  requestedDialog: 'settings' | null;
  highlightEmailAlerts: boolean;
  requestAccountSettingsForEmailAlerts: () => void;
  clearRequestedDialog: () => void;
  setTheme: (theme: ThemeMode) => void;
  setLang: (lang: SupportedLang) => void;
  updateActiveProfile: (
    updates: Partial<Pick<MockAccount, 'name' | 'email' | 'phone' | 'photoUrl'>>
  ) => void;
  switchAccount: (accountId: string) => void;
  addAccount: (account: Omit<MockAccount, 'id' | 'role'>) => MockAccount;
  deleteActiveAccount: () => boolean;
  changePlan: (plan: PlanId) => Promise<{ success: boolean; error?: string }>;
  refreshBilling: () => Promise<void>;
  addNotification: (title: string, body: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearAllNotifications: () => void;
  toggleNotificationPref: (key: keyof NotificationPrefs) => void;
}

const ProfileMenuContext = createContext<ProfileMenuContextType | undefined>(undefined);

export const ProfileMenuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session } = useAuth();
  const { currentLanguage, setLanguage } = useLanguage();

  const [state, setState] = useState<StoredState>(() => loadUserState(user?.id));
  const [plan, setPlanState] = useState<PlanId>('free');
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingTableReady, setBillingTableReady] = useState(true);
  const [requestedDialog, setRequestedDialog] = useState<'settings' | null>(null);
  const [highlightEmailAlerts, setHighlightEmailAlerts] = useState(false);

  const requestAccountSettingsForEmailAlerts = useCallback(() => {
    setHighlightEmailAlerts(true);
    setRequestedDialog('settings');
  }, []);

  const clearRequestedDialog = useCallback(() => {
    setRequestedDialog(null);
    setHighlightEmailAlerts(false);
  }, []);

  // Reload isolated per-user state whenever the logged-in user changes.
  useEffect(() => {
    setState(loadUserState(user?.id));
    setPlanState('free');
    setTransactions([]);
  }, [user?.id]);

  // Always sync and activate the currently logged-in Supabase user's own details.
  useEffect(() => {
    if (!user?.id || !user?.email) return;
    const authId = `sb-${user.id}`;
    const authEmail = user.email.trim();
    const authName = (
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      authEmail.split('@')[0]
    ).trim();
    const authPhone = (user.user_metadata?.phone || user.phone || '').trim();
    const authAvatar = (
      user.user_metadata?.avatar_url ||
      user.user_metadata?.picture ||
      ''
    ).trim();
    const metaEmailAlerts =
      typeof user.user_metadata?.email_alerts_enabled === 'boolean'
        ? user.user_metadata.email_alerts_enabled
        : undefined;

    setState((prev) => {
      const nextNotificationPrefs =
        metaEmailAlerts !== undefined &&
        prev.notificationPrefs.emailAlerts !== metaEmailAlerts
          ? { ...prev.notificationPrefs, emailAlerts: metaEmailAlerts }
          : prev.notificationPrefs;

      const existing = prev.accounts.find((a) => a.id === authId);
      if (existing) {
        const updatedPhoto = existing.photoUrl || authAvatar;
        const updatedName = existing.name || authName;
        const updatedPhone = existing.phone || authPhone;
        const needsUpdate =
          prev.activeAccountId !== authId ||
          updatedPhoto !== existing.photoUrl ||
          updatedName !== existing.name ||
          updatedPhone !== existing.phone ||
          nextNotificationPrefs !== prev.notificationPrefs;
        if (!needsUpdate) return prev;
        return {
          ...prev,
          activeAccountId: authId,
          notificationPrefs: nextNotificationPrefs,
          accounts: prev.accounts.map((a) =>
            a.id === authId
              ? {
                  ...a,
                  name: updatedName,
                  email: authEmail,
                  phone: updatedPhone,
                  photoUrl: updatedPhoto,
                }
              : a
          ),
        };
      }

      const supabaseAccount: MockAccount = {
        id: authId,
        name: authName,
        email: authEmail,
        phone: authPhone,
        photoUrl: authAvatar,
        role: 'Member',
      };
      return {
        ...prev,
        notificationPrefs: nextNotificationPrefs,
        accounts: [supabaseAccount, ...prev.accounts],
        activeAccountId: authId,
      };
    });
  }, [user?.id, user?.email, user?.phone, user?.user_metadata]);

  // Persist per-user state to localStorage across navigation and refreshes.
  useEffect(() => {
    try {
      localStorage.setItem(getStorageKey(user?.id), JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully.
    }
  }, [user?.id, state]);

  // Apply appearance instantly (Light / Dark / System).
  useEffect(() => {
    const root = document.documentElement;
    const apply = (mode: ThemeMode) => {
      if (mode === 'dark') {
        root.classList.add('dark');
      } else if (mode === 'light') {
        root.classList.remove('dark');
      } else {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        root.classList.toggle('dark', prefersDark);
      }
    };

    apply(state.theme);

    if (state.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => apply('system');
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [state.theme]);

  // Load real billing transactions & derived current plan from Supabase via backend.
  const refreshBilling = useCallback(async () => {
    if (!session?.access_token) {
      setPlanState('free');
      setTransactions([]);
      setBillingTableReady(true);
      return;
    }

    setBillingLoading(true);
    try {
      const response = await fetch(getApiEndpoint('billing/transactions'), {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });
      if (!response.ok) {
        setPlanState('free');
        setTransactions([]);
        return;
      }
      const data = await response.json();
      setBillingTableReady(data?.tableReady !== false);
      const rows = Array.isArray(data?.transactions) ? data.transactions : [];
      setTransactions(rows);
      const derived = data?.currentPlan;
      setPlanState(
        derived === 'pro' || derived === 'enterprise' ? derived : 'free'
      );
    } catch {
      setPlanState('free');
      setTransactions([]);
    } finally {
      setBillingLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void refreshBilling();
  }, [refreshBilling]);

  const changePlan = useCallback(
    async (nextPlan: PlanId): Promise<{ success: boolean; error?: string }> => {
      if (!session?.access_token) {
        return { success: false, error: 'Please sign in to change your plan.' };
      }

      setBillingLoading(true);
      try {
        const response = await fetch(getApiEndpoint('billing/transactions'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ plan: nextPlan, payment_method: 'self_service' }),
        });

        let data: any = null;
        try {
          data = await response.json();
        } catch {
          data = null;
        }

        if (!response.ok) {
          if (response.status === 503) {
            setBillingTableReady(false);
          }
          return {
            success: false,
            error: data?.detail || 'Failed to record payment transaction.',
          };
        }

        setBillingTableReady(true);
        setPlanState(nextPlan);
        if (data?.transaction) {
          setTransactions((prev) => [data.transaction, ...prev]);
        } else {
          await refreshBilling();
        }
        return { success: true };
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || 'Unable to reach billing service.',
        };
      } finally {
        setBillingLoading(false);
      }
    },
    [session?.access_token, refreshBilling]
  );

  const activeAccount = useMemo<MockAccount>(() => {
    const found = state.accounts.find((a) => a.id === state.activeAccountId);
    if (found) return found;
    if (state.accounts[0]) return state.accounts[0];
    return {
      id: user ? `sb-${user.id}` : 'guest',
      name:
        user?.user_metadata?.full_name ||
        user?.user_metadata?.name ||
        user?.email?.split('@')[0] ||
        'User',
      email: user?.email || '',
      phone: user?.user_metadata?.phone || user?.phone || '',
      photoUrl: user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '',
      role: 'Member',
    };
  }, [state.accounts, state.activeAccountId, user]);

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications]
  );

  const lang: SupportedLang =
    currentLanguage === 'hi' || currentLanguage === 'kn' ? currentLanguage : 'en';
  const strings = useMemo(() => getProfileStrings(lang), [lang]);

  const setTheme = (theme: ThemeMode) => {
    setState((prev) => ({ ...prev, theme }));
  };

  const setLang = (nextLang: SupportedLang) => {
    setLanguage(nextLang);
  };

  const updateActiveProfile = (
    updates: Partial<Pick<MockAccount, 'name' | 'email' | 'phone' | 'photoUrl'>>
  ) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === prev.activeAccountId ? { ...a, ...updates } : a
      ),
    }));
  };

  const switchAccount = (accountId: string) => {
    setState((prev) =>
      prev.accounts.some((a) => a.id === accountId)
        ? { ...prev, activeAccountId: accountId }
        : prev
    );
  };

  const addAccount = (account: Omit<MockAccount, 'id' | 'role'>): MockAccount => {
    const newAccount: MockAccount = {
      id: `acc-${Date.now()}`,
      name: account.name.trim(),
      email: account.email.trim(),
      phone: account.phone.trim(),
      photoUrl: account.photoUrl.trim(),
      role: 'Member',
    };
    setState((prev) => ({
      ...prev,
      accounts: [...prev.accounts, newAccount],
      activeAccountId: newAccount.id,
    }));
    return newAccount;
  };

  const deleteActiveAccount = (): boolean => {
    let switchedToRemaining = false;
    setState((prev) => {
      const remaining = prev.accounts.filter((a) => a.id !== prev.activeAccountId);
      if (remaining.length > 0) {
        switchedToRemaining = true;
        return {
          ...prev,
          accounts: remaining,
          activeAccountId: remaining[0].id,
        };
      }
      return createDefaultState();
    });
    return switchedToRemaining;
  };

  const addNotification = useCallback((title: string, body: string) => {
    const now = new Date();
    const formattedTime = now.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const newItem: NotificationItem = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      body,
      time: formattedTime,
      read: false,
    };
    setState((prev) => ({
      ...prev,
      notifications: [newItem, ...prev.notifications].slice(0, 50),
    }));
  }, []);

  const markNotificationRead = (id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n
      ),
    }));
  };

  const markAllNotificationsRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  const clearAllNotifications = () => {
    setState((prev) => ({
      ...prev,
      notifications: [],
    }));
  };

  const toggleNotificationPref = (key: keyof NotificationPrefs) => {
    const nextVal = !state.notificationPrefs[key];
    setState((prev) => ({
      ...prev,
      notificationPrefs: {
        ...prev.notificationPrefs,
        [key]: nextVal,
      },
    }));

    if (key === 'emailAlerts' && user) {
      void supabase.auth
        .updateUser({ data: { email_alerts_enabled: nextVal } })
        .catch((err) => {
          console.warn('Failed to sync email_alerts_enabled preference:', err);
        });
    }
  };

  return (
    <ProfileMenuContext.Provider
      value={{
        accounts: state.accounts,
        activeAccount,
        theme: state.theme,
        plan,
        transactions,
        billingLoading,
        billingTableReady,
        notifications: state.notifications,
        unreadCount,
        notificationPrefs: state.notificationPrefs,
        lang,
        strings,
        requestedDialog,
        highlightEmailAlerts,
        requestAccountSettingsForEmailAlerts,
        clearRequestedDialog,
        setTheme,
        setLang,
        updateActiveProfile,
        switchAccount,
        addAccount,
        deleteActiveAccount,
        changePlan,
        refreshBilling,
        addNotification,
        markNotificationRead,
        markAllNotificationsRead,
        clearAllNotifications,
        toggleNotificationPref,
      }}
    >
      {children}
    </ProfileMenuContext.Provider>
  );
};

export const useProfileMenu = () => {
  const ctx = useContext(ProfileMenuContext);
  if (!ctx) {
    throw new Error('useProfileMenu must be used within ProfileMenuProvider');
  }
  return ctx;
};
