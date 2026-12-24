import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  CreditCard,
  Globe,
  HelpCircle,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { ThemeMode, useProfileMenu } from '@/contexts/ProfileMenuContext';
import { SupportedLang } from '@/data/profileMenuTranslations';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import {
  ProfileDialogKey,
  ProfileMenuDialogs,
  UserAvatar,
} from '@/components/header/ProfileMenuDialogs';

interface HeaderProps {
  compact?: boolean;
  transparent?: boolean;
}

const BILLING_PROMPT_PREFIX = 'interview_vault_billing_prompted_';

const Header = ({ compact = false, transparent = false }: HeaderProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, session, signOut } = useAuth();
  const {
    activeAccount,
    theme,
    lang,
    notifications,
    unreadCount,
    strings,
    plan,
    transactions,
    billingLoading,
    requestedDialog,
    highlightEmailAlerts: ctxHighlightEmailAlerts,
    clearRequestedDialog,
    setTheme,
    setLang,
    markNotificationRead,
    markAllNotificationsRead,
    clearAllNotifications,
  } = useProfileMenu();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [openDialog, setOpenDialog] = useState<ProfileDialogKey>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  const menuContainerRef = useRef<HTMLDivElement>(null);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Allow other pages (e.g. Dashboard digest prompt) to open Account Settings via context
  useEffect(() => {
    if (requestedDialog === 'settings') {
      setMenuOpen(false);
      setOpenDialog('settings');
    }
  }, [requestedDialog]);

  // Close desktop dropdown on outside click or Escape key.
  useEffect(() => {
    if (!menuOpen || isMobile) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        triggerBtnRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen, isMobile]);

  const handleOpenDialog = (dialog: ProfileDialogKey) => {
    setMenuOpen(false);
    setOpenDialog(dialog);
  };

  const handleThemeSelect = (mode: ThemeMode) => {
    setTheme(mode);
    const label =
      mode === 'light' ? strings.light : mode === 'dark' ? strings.dark : strings.system;
    toast.success(`${strings.themeChangedToast} ${label}`);
  };

  const handleLanguageSelect = (nextLang: SupportedLang) => {
    setLang(nextLang);
    const label =
      nextLang === 'hi' ? 'हिन्दी' : nextLang === 'kn' ? 'ಕನ್ನಡ' : 'English';
    toast.success(`${strings.languageChangedToast} ${label}`);
  };

  // Auto-open Billing & Plan once per login session for first-time or unused accounts
  useEffect(() => {
    if (!user?.id || !session?.access_token || billingLoading) return;
    if (location.pathname.startsWith('/auth')) return;

    const sessionKey = `${BILLING_PROMPT_PREFIX}${user.id}_${session.access_token.slice(-16)}`;
    try {
      if (sessionStorage.getItem(sessionKey)) return;
    } catch {
      return;
    }

    if (plan !== 'free' || transactions.length > 0) {
      try {
        sessionStorage.setItem(sessionKey, '1');
      } catch {
        // ignore storage errors
      }
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const checkIfUnusedUser = async () => {
      try {
        const [appsRes, resumesRes, eventsRes, digestRes] = await Promise.all([
          supabase.from('applications').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('resumes').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('interview_events').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('email_digest_preferences' as any).select('*', { count: 'exact', head: true }).eq('user_id', user.id),
        ]);

        if (cancelled) return;

        // If any core query failed (e.g. transient network), skip auto-popup safely rather than guessing
        const appsCount = appsRes.error ? -1 : (appsRes.count ?? 0);
        const resumesCount = resumesRes.error ? -1 : (resumesRes.count ?? 0);
        const eventsCount = eventsRes.error ? -1 : (eventsRes.count ?? 0);
        const digestCount = digestRes.error ? 0 : (digestRes.count ?? 0);

        if (appsCount < 0 || resumesCount < 0 || eventsCount < 0) return;

        try {
          sessionStorage.setItem(sessionKey, '1');
        } catch {
          // ignore storage errors
        }

        const hasUsedApp =
          appsCount > 0 || resumesCount > 0 || eventsCount > 0 || digestCount > 0;

        if (!hasUsedApp) {
          timer = setTimeout(() => {
            if (!cancelled) {
              setOpenDialog('billing');
            }
          }, 450);
        }
      } catch (err) {
        console.error('Billing onboarding check failed:', err);
      }
    };

    void checkIfUnusedUser();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [user?.id, session?.access_token, billingLoading, plan, transactions.length, location.pathname]);

  const handleConfirmSignOut = async () => {
    try {
      Object.keys(sessionStorage).forEach((key) => {
        if (key.startsWith(BILLING_PROMPT_PREFIX)) {
          sessionStorage.removeItem(key);
        }
      });
    } catch {
      // ignore storage errors
    }
    if (user) {
      await signOut();
      navigate('/auth/login', { replace: true });
    } else {
      toast.success(strings.signedOutToast);
      navigate('/auth/login', { replace: true });
    }
  };

  const rowClass =
    'w-full flex items-center gap-3 px-3 rounded-lg text-sm font-medium text-foreground hover:bg-blue-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors text-left ' +
    (isMobile ? 'min-h-[44px] py-2.5' : 'py-2');

  const renderMenuContent = () => (
    <div className="space-y-1">
      {/* 1. Name and email at the top */}
      <div className="flex items-center gap-3 px-3 py-2.5">
        <UserAvatar
          name={activeAccount.name}
          photoUrl={activeAccount.photoUrl}
          sizeClass="h-10 w-10"
          textClass="text-sm"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground truncate">
            {activeAccount.name}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {activeAccount.email}
          </p>
        </div>
      </div>

      <Separator className="my-1" />

      {/* 2. My profile */}
      <button
        type="button"
        role="menuitem"
        className={rowClass}
        onClick={() => handleOpenDialog('profile')}
      >
        <User className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
        <span>{strings.myProfile}</span>
      </button>

      {/* 3. Account settings */}
      <button
        type="button"
        role="menuitem"
        className={rowClass}
        onClick={() => handleOpenDialog('settings')}
      >
        <Settings className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
        <span>{strings.accountSettings}</span>
      </button>

      {/* 4. Billing and plan */}
      <button
        type="button"
        role="menuitem"
        className={rowClass}
        onClick={() => handleOpenDialog('billing')}
      >
        <CreditCard className="h-4 w-4 text-purple-600 dark:text-purple-400 shrink-0" />
        <span>{strings.billingAndPlan}</span>
      </button>

      {/* 5. Switch account */}
      <button
        type="button"
        role="menuitem"
        className={rowClass}
        onClick={() => handleOpenDialog('switch')}
      >
        <Users className="h-4 w-4 text-purple-600 dark:text-purple-400 shrink-0" />
        <span>{strings.switchAccount}</span>
      </button>

      <Separator className="my-1" />

      {/* 6. Appearance: Light, Dark or System */}
      <div className="px-3 py-2 space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          {theme === 'dark' ? (
            <Moon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          ) : theme === 'system' ? (
            <Monitor className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          ) : (
            <Sun className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          )}
          <span>{strings.appearance}</span>
        </div>
        <div
          className="grid grid-cols-3 gap-1 rounded-lg bg-blue-50/70 dark:bg-slate-800 p-1"
          role="group"
          aria-label={strings.appearance}
        >
          {(
            [
              ['light', strings.light, Sun],
              ['dark', strings.dark, Moon],
              ['system', strings.system, Monitor],
            ] as const
          ).map(([mode, label, Icon]) => {
            const active = theme === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => handleThemeSelect(mode)}
                className={`flex items-center justify-center gap-1 rounded-md text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isMobile ? 'min-h-[44px]' : 'py-1.5'
                } ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 7. Language: English, Hindi or Kannada */}
      <div className="px-3 py-2 space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Globe className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
          <span>{strings.language}</span>
        </div>
        <div
          className="grid grid-cols-3 gap-1 rounded-lg bg-purple-50/70 dark:bg-slate-800 p-1"
          role="group"
          aria-label={strings.language}
        >
          {(
            [
              ['en', strings.english],
              ['hi', strings.hindi],
              ['kn', strings.kannada],
            ] as const
          ).map(([code, label]) => {
            const active = lang === code;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                onClick={() => handleLanguageSelect(code)}
                className={`flex items-center justify-center rounded-md text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
                  isMobile ? 'min-h-[44px]' : 'py-1.5'
                } ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <Separator className="my-1" />

      {/* 8. Help and support */}
      <button
        type="button"
        role="menuitem"
        className={rowClass}
        onClick={() => handleOpenDialog('help')}
      >
        <HelpCircle className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
        <span>{strings.helpAndSupport}</span>
      </button>

      <Separator className="my-1" />

      {/* 9. Sign out */}
      <button
        type="button"
        role="menuitem"
        className={`${rowClass} text-destructive hover:bg-red-50 dark:hover:bg-red-950/40`}
        onClick={() => handleOpenDialog('signout')}
      >
        <LogOut className="h-4 w-4 shrink-0" />
        <span>{strings.signOut}</span>
      </button>
    </div>
  );

  return (
    <header
      className={
        transparent
          ? 'absolute top-0 left-0 right-0 z-40 w-full h-16 sm:h-[68px] px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0 bg-transparent'
          : 'sticky top-0 z-40 w-full h-16 sm:h-[68px] px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0 app-header-glass'
      }
    >
      {/* Left: Logo + App name (returns to Home) */}
      <button
        type="button"
        onClick={() => navigate('/')}
        aria-label={`${strings.appName} - Home`}
        className="flex items-center gap-2.5 sm:gap-3 cursor-pointer hover:opacity-90 transition-opacity flex-shrink min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <span className="relative h-11 w-11 sm:h-12 sm:w-12 shrink-0 overflow-hidden rounded-full">
          <img
            src="/logo.png"
            alt="Interview Vault Logo"
            className="absolute max-w-none w-[180%] h-[180%] -left-[32.1%] -top-[27.8%] pointer-events-none select-none"
          />
        </span>
        <span className="text-base sm:text-lg md:text-xl font-bold text-white bg-gradient-to-r from-blue-600 to-purple-600 px-3 sm:px-3.5 py-1.5 rounded-lg shadow-md whitespace-nowrap leading-none">
          {strings.appName}
        </span>
      </button>

      {/* Right: Notification Bell + Profile Avatar Menu (visible only when logged in) */}
      {user && (
        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
        {/* Notifications Bell Popover */}
        <Popover open={notifOpen} onOpenChange={setNotifOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`${strings.notificationsLabel}${unreadCount > 0 ? ` (${unreadCount})` : ''}`}
              className="relative rounded-full bg-white/95 dark:bg-slate-900 border border-blue-200 dark:border-slate-700 text-blue-700 dark:text-blue-300 shadow-sm hover:bg-blue-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors flex items-center justify-center h-9 w-9 sm:h-10 sm:w-10"
            >
              <Bell className="h-[18px] w-[18px]" />
              {unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-blue-600 to-purple-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900"
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 sm:w-96 p-0 overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-blue-50 to-purple-50 dark:from-slate-800 dark:to-slate-800 border-b border-border">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">{strings.notifications}</h2>
                {unreadCount > 0 && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-600 text-white">
                    {unreadCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      markAllNotificationsRead();
                      toast.success(strings.allMarkedReadToast);
                    }}
                    className="h-7 px-2 text-xs text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-slate-700"
                  >
                    <CheckCheck className="h-3.5 w-3.5 mr-1" />
                    {strings.markAllRead}
                  </Button>
                )}
                {notifications.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      clearAllNotifications();
                      toast.success(strings.allClearedToast);
                    }}
                    className="h-7 px-2 text-xs text-destructive hover:bg-red-50 dark:hover:bg-red-950/40"
                    aria-label={strings.clearAll}
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    {strings.clearAll}
                  </Button>
                )}
              </div>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-border">
              {notifications.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {strings.noNotifications}
                </p>
              ) : (
                notifications.map((item) => (
                  <div
                    key={item.id}
                    className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                      !item.read
                        ? 'bg-blue-50/50 dark:bg-blue-950/20'
                        : 'bg-background opacity-75'
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                        !item.read ? 'bg-blue-600' : 'bg-transparent border border-muted-foreground/30'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-foreground truncate">
                          {item.title}
                        </p>
                        <span className="text-[11px] text-muted-foreground shrink-0">
                          {item.time}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-snug">{item.body}</p>
                      {!item.read && (
                        <button
                          type="button"
                          onClick={() => {
                            markNotificationRead(item.id);
                            toast.success(strings.markedReadToast);
                          }}
                          className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
                        >
                          {strings.markRead}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            {unreadCount === 0 && notifications.length > 0 && (
              <div className="px-4 py-2 text-center text-xs text-muted-foreground border-t border-border bg-muted/30">
                {strings.noUnread}
              </div>
            )}
          </PopoverContent>
        </Popover>

        {/* Profile Avatar & Dropdown / Mobile Bottom Sheet */}
        <div ref={menuContainerRef} className="relative">
          <button
            ref={triggerBtnRef}
            type="button"
            aria-label={strings.profileMenuLabel}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              setNotifOpen(false);
              setMenuOpen((prev) => !prev);
            }}
            className="rounded-full p-0.5 ring-2 ring-blue-200 dark:ring-slate-700 hover:ring-purple-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-all shadow-sm bg-white dark:bg-slate-900"
          >
            <UserAvatar
              name={activeAccount.name}
              photoUrl={activeAccount.photoUrl}
              sizeClass="h-9 w-9"
              textClass="text-xs"
            />
          </button>

          {/* Desktop Dropdown Menu */}
          {!isMobile && menuOpen && (
            <div
              role="menu"
              aria-label={strings.profileMenuLabel}
              className="absolute right-0 mt-2 w-72 rounded-xl border border-blue-100 dark:border-slate-700 bg-popover text-popover-foreground shadow-xl p-1.5 z-50 animate-in fade-in-0 zoom-in-95 duration-100"
            >
              {renderMenuContent()}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Mobile Bottom Sheet Menu */}
      {user && isMobile && (
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent
            side="bottom"
            className="rounded-t-2xl px-3 pb-6 pt-4 max-h-[90vh] overflow-y-auto"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{strings.profileMenuLabel}</SheetTitle>
            </SheetHeader>
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-foreground/30" />
            {renderMenuContent()}
          </SheetContent>
        </Sheet>
      )}

      {/* All Menu Dialogs */}
      {user && (
        <ProfileMenuDialogs
          openDialog={openDialog}
          highlightEmailAlerts={ctxHighlightEmailAlerts}
          onClose={() => {
            setOpenDialog(null);
            clearRequestedDialog();
          }}
          onConfirmSignOut={handleConfirmSignOut}
        />
      )}
    </header>
  );
};

export default Header;
