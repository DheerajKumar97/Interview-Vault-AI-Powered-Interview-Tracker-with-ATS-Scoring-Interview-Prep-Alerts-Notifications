import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { getApiEndpoint } from '@/config/api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  PLAN_CATALOG,
  PlanId,
  useProfileMenu,
} from '@/contexts/ProfileMenuContext';
import { getInitials } from '@/data/profileMenuTranslations';

export type ProfileDialogKey =
  | null
  | 'profile'
  | 'settings'
  | 'billing'
  | 'switch'
  | 'help'
  | 'signout';

interface ProfileMenuDialogsProps {
  openDialog: ProfileDialogKey;
  highlightEmailAlerts?: boolean;
  onClose: () => void;
  onConfirmSignOut: () => Promise<void> | void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CONFETTI_COLORS = [
  '#2563EB', // blue
  '#9333EA', // purple
  '#22C55E', // green
  '#F59E0B', // amber
  '#EC4899', // pink
  '#38BDF8', // sky
];

interface ConfettiPiece {
  id: number;
  dx: number;
  dy: number;
  rot: number;
  color: string;
  width: number;
  height: number;
  delay: number;
  dur: number;
  round: boolean;
}

function createConfettiBurst(count = 42): ConfettiPiece[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.28;
    const distance = 120 + Math.random() * 210;
    return {
      id: i,
      dx: Math.round(Math.cos(angle) * distance),
      dy: Math.round(Math.sin(angle) * distance - 55),
      rot: Math.round((Math.random() - 0.5) * 720),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      width: 6 + Math.round(Math.random() * 6),
      height: 8 + Math.round(Math.random() * 8),
      delay: Math.round(Math.random() * 140),
      dur: 1.15 + Math.random() * 0.65,
      round: i % 5 === 0,
    };
  });
}

export const UserAvatar: React.FC<{
  name: string;
  photoUrl?: string;
  sizeClass?: string;
  textClass?: string;
}> = ({ name, photoUrl, sizeClass = 'h-9 w-9', textClass = 'text-xs' }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  if (photoUrl && !imgError) {
    return (
      <img
        src={photoUrl}
        alt={name}
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-full object-cover border border-blue-200 dark:border-blue-800 shrink-0`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} ${textClass} rounded-full bg-gradient-to-br from-blue-600 to-purple-600 text-white font-semibold flex items-center justify-center shrink-0 select-none shadow-sm`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
};

export const ProfileMenuDialogs: React.FC<ProfileMenuDialogsProps> = ({
  openDialog,
  highlightEmailAlerts = false,
  onClose,
  onConfirmSignOut,
}) => {
  const {
    accounts,
    activeAccount,
    plan,
    transactions,
    billingLoading,
    billingTableReady,
    notificationPrefs,
    strings,
    updateActiveProfile,
    switchAccount,
    addAccount,
    deleteActiveAccount,
    changePlan,
    refreshBilling,
    toggleNotificationPref,
  } = useProfileMenu();

  // My Profile state
  const [name, setName] = useState(activeAccount.name);
  const [email, setEmail] = useState(activeAccount.email);
  const [phone, setPhone] = useState(activeAccount.phone);
  const [photoUrl, setPhotoUrl] = useState(activeAccount.photoUrl);
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Account Settings state
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const emailAlertsRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openDialog === 'settings' && highlightEmailAlerts) {
      const timer = setTimeout(() => {
        emailAlertsRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [openDialog, highlightEmailAlerts]);

  // Switch Account state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newAccName, setNewAccName] = useState('');
  const [newAccEmail, setNewAccEmail] = useState('');
  const [newAccPhone, setNewAccPhone] = useState('');
  const [addAccError, setAddAccError] = useState('');

  // Help & Support state
  const [betaPopupOpen, setBetaPopupOpen] = useState(false);
  const [confettiBurstKey, setConfettiBurstKey] = useState(0);
  const [faqQuery, setFaqQuery] = useState('');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportError, setSupportError] = useState('');
  const [supportSending, setSupportSending] = useState(false);
  const [supportSubmitted, setSupportSubmitted] = useState(false);

  // Reset form drafts whenever a dialog opens
  useEffect(() => {
    if (openDialog === 'profile') {
      setName(activeAccount.name);
      setEmail(activeAccount.email);
      setPhone(activeAccount.phone);
      setPhotoUrl(activeAccount.photoUrl);
      setProfileErrors({});
    } else if (openDialog === 'settings') {
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwError('');
      setDeleteConfirmOpen(false);
    } else if (openDialog === 'switch') {
      setShowAddForm(false);
      setNewAccName('');
      setNewAccEmail('');
      setNewAccPhone('');
      setAddAccError('');
    } else if (openDialog === 'billing') {
      setBetaPopupOpen(false);
      void refreshBilling();
    } else if (openDialog === 'help') {
      setFaqQuery('');
      setOpenFaqIndex(0);
      setSupportSubject('');
      setSupportMessage('');
      setSupportError('');
      setSupportSending(false);
      setSupportSubmitted(false);
    }
  }, [openDialog, activeAccount]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setProfileErrors((prev) => ({ ...prev, photo: 'Please select a valid image file.' }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoUrl(reader.result);
        setProfileErrors((prev) => {
          const next = { ...prev };
          delete next.photo;
          return next;
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = strings.nameRequired;
    if (!EMAIL_RE.test(email.trim())) errs.email = strings.validEmailRequired;
    const digits = phone.replace(/\D/g, '');
    if (phone.trim() && (digits.length < 7 || digits.length > 15)) {
      errs.phone = strings.validPhoneRequired;
    }
    setProfileErrors(errs);
    if (Object.keys(errs).length > 0) return;

    updateActiveProfile({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      photoUrl: photoUrl.trim(),
    });
    toast.success(strings.profileUpdated);
    onClose();
  };

  const handleUpdatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPw.trim()) {
      setPwError(strings.currentPasswordRequired);
      return;
    }
    if (newPw.length < 8) {
      setPwError(strings.passwordTooShort);
      return;
    }
    if (newPw !== confirmPw) {
      setPwError(strings.passwordsMismatch);
      return;
    }
    setPwError('');
    setCurrentPw('');
    setNewPw('');
    setConfirmPw('');
    toast.success(strings.passwordUpdated);
  };

  const handleDeleteAccount = async () => {
    setDeleteConfirmOpen(false);
    const hasRemaining = deleteActiveAccount();
    toast.success(strings.accountDeleted);
    onClose();
    if (!hasRemaining) {
      await onConfirmSignOut();
    }
  };

  const handleDownloadInvoice = (invoiceId: string, date: string, invoicePlan: string, amount: string) => {
    const content = [
      'INTERVIEW VAULT - INVOICE',
      '==========================',
      `Invoice ID : ${invoiceId}`,
      `Date       : ${date}`,
      `Account    : ${activeAccount.name} (${activeAccount.email})`,
      `Plan       : ${invoicePlan}`,
      `Amount     : ${amount}`,
      `Status     : Paid`,
      '',
      'Thank you for using Interview Vault!',
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoiceId}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`${strings.invoiceDownloaded} ${invoiceId}`);
  };

  const handleSwitchPlan = (_nextPlan: PlanId, _planName: string) => {
    setConfettiBurstKey((k) => k + 1);
    setBetaPopupOpen(true);
  };

  const confettiPieces = useMemo(
    () => (betaPopupOpen ? createConfettiBurst(42) : []),
    [betaPopupOpen, confettiBurstKey]
  );

  const handleAddAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (newAccName.trim().length < 2) {
      setAddAccError(strings.nameRequired);
      return;
    }
    if (!EMAIL_RE.test(newAccEmail.trim())) {
      setAddAccError(strings.validEmailRequired);
      return;
    }
    setAddAccError('');
    addAccount({
      name: newAccName,
      email: newAccEmail,
      phone: newAccPhone,
      photoUrl: '',
    });
    toast.success(strings.accountAdded);
    onClose();
  };

  const faqs = useMemo(
    () => [
      { q: strings.faq1Q, a: strings.faq1A },
      { q: strings.faq2Q, a: strings.faq2A },
      { q: strings.faq3Q, a: strings.faq3A },
      { q: strings.faq4Q, a: strings.faq4A },
    ],
    [strings]
  );

  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (item) => item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q)
    );
  }, [faqs, faqQuery]);

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedQuery = supportSubject.trim();
    const cleanedDescription = supportMessage.trim();
    if (!cleanedQuery || !cleanedDescription) {
      setSupportError(strings.subjectMessageRequired);
      return;
    }

    setSupportError('');
    setSupportSending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setSupportError('Please sign in to send a support query.');
        toast.error('Please sign in to send a support query.');
        return;
      }

      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const sentTime = `${new Date().toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'medium',
      })} (${tz})`;

      const response = await fetch(getApiEndpoint('/send-support-email'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          userName: activeAccount.name,
          userEmail: activeAccount.email,
          query: cleanedQuery,
          description: cleanedDescription,
          sentTime,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.detail || payload?.message || 'Failed to send support query.');
      }

      setSupportSubject('');
      setSupportMessage('');
      setSupportSubmitted(true);
      toast.success(strings.messageSentTitle);
    } catch (error: any) {
      const msg = error?.message || 'Failed to send support query. Please try again.';
      setSupportError(msg);
      toast.error(msg);
    } finally {
      setSupportSending(false);
    }
  };

  const planDescriptions: Record<PlanId, string> = {
    free: strings.planFreeDesc,
    pro: strings.planProDesc,
    enterprise: strings.planEnterpriseDesc,
  };

  const planIncludesLabels: Record<PlanId, string> = {
    free: strings.planFreeIncludesLabel,
    pro: strings.planProIncludesLabel,
    enterprise: strings.planEnterpriseIncludesLabel,
  };

  const planFeatures: Record<PlanId, string[]> = {
    free: strings.planFreeFeatures,
    pro: strings.planProFeatures,
    enterprise: strings.planEnterpriseFeatures,
  };

  return (
    <>
      {/* 2. My Profile */}
      <Dialog open={openDialog === 'profile'} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{strings.myProfile}</DialogTitle>
            <DialogDescription>{strings.myProfileDesc}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex items-center gap-4 p-3 rounded-xl bg-blue-50/70 dark:bg-slate-800/70 border border-blue-100 dark:border-slate-700">
              <UserAvatar name={name || activeAccount.name} photoUrl={photoUrl} sizeClass="h-14 w-14" textClass="text-lg" />
              <div className="flex-1 min-w-0 space-y-2">
                <Label className="text-xs text-muted-foreground">{strings.profilePhoto}</Label>
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                    aria-label={strings.uploadPhoto}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5 mr-1.5" />
                    {strings.uploadPhoto}
                  </Button>
                  {photoUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setPhotoUrl('')}
                      className="text-destructive hover:text-destructive"
                    >
                      {strings.removePhoto}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pm-photo-url">{strings.photoUrlPlaceholder}</Label>
              <Input
                id="pm-photo-url"
                value={photoUrl.startsWith('data:') ? '' : photoUrl}
                onChange={(e) => setPhotoUrl(e.target.value)}
                placeholder="https://example.com/avatar.jpg"
              />
              {profileErrors.photo && (
                <p className="text-xs text-destructive">{profileErrors.photo}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pm-name">{strings.fullName}</Label>
              <Input
                id="pm-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!profileErrors.name}
              />
              {profileErrors.name && (
                <p className="text-xs text-destructive">{profileErrors.name}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pm-email">{strings.email}</Label>
              <Input
                id="pm-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!profileErrors.email}
              />
              {profileErrors.email && (
                <p className="text-xs text-destructive">{profileErrors.email}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pm-phone">{strings.phone}</Label>
              <Input
                id="pm-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                aria-invalid={!!profileErrors.phone}
              />
              {profileErrors.phone && (
                <p className="text-xs text-destructive">{profileErrors.phone}</p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={onClose}>
                {strings.cancel}
              </Button>
              <Button
                type="submit"
                className="bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:opacity-95"
              >
                {strings.saveChanges}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 3. Account Settings */}
      <Dialog open={openDialog === 'settings'} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{strings.accountSettings}</DialogTitle>
            <DialogDescription>{strings.accountSettingsDesc}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpdatePassword} className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">{strings.changePassword}</h3>
            <div className="space-y-1.5">
              <Label htmlFor="pw-current">{strings.currentPassword}</Label>
              <Input
                id="pw-current"
                type="password"
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pw-new">{strings.newPassword}</Label>
                <Input
                  id="pw-new"
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw-confirm">{strings.confirmPassword}</Label>
                <Input
                  id="pw-confirm"
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                />
              </div>
            </div>
            {pwError && <p className="text-xs text-destructive">{pwError}</p>}
            <Button type="submit" size="sm" className="bg-blue-600 hover:bg-blue-700 text-white">
              {strings.updatePassword}
            </Button>
          </form>

          <Separator />

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              {strings.notificationPreferences}
            </h3>
            {highlightEmailAlerts && !notificationPrefs.emailAlerts && (
              <div className="animate-email-alert-blink rounded-lg border border-blue-400/60 bg-blue-50/80 dark:bg-blue-950/50 dark:border-blue-500/50 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">
                Turn on <strong>Email alerts</strong> below to configure and receive Scheduled Email Digests.
              </div>
            )}
            {(
              [
                ['emailAlerts', strings.emailAlerts, strings.emailAlertsDesc],
                ['interviewReminders', strings.interviewReminders, strings.interviewRemindersDesc],
                ['weeklyDigest', strings.weeklyDigest, strings.weeklyDigestDesc],
                ['marketingUpdates', strings.marketingUpdates, strings.marketingUpdatesDesc],
              ] as const
            ).map(([key, title, desc]) => {
              const isHighlighted =
                key === 'emailAlerts' && highlightEmailAlerts && !notificationPrefs.emailAlerts;
              return (
              <div
                key={key}
                ref={key === 'emailAlerts' ? emailAlertsRowRef : undefined}
                className={`flex items-center justify-between gap-3 rounded-lg border p-3 transition-all ${
                  isHighlighted
                    ? 'border-blue-500 ring-2 ring-blue-500/35 bg-blue-50/70 dark:bg-blue-950/40'
                    : 'border-border'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-xs text-muted-foreground">{desc}</p>
                </div>
                <Switch
                  checked={notificationPrefs[key]}
                  onCheckedChange={() => {
                    toggleNotificationPref(key);
                    toast.success(strings.toggleUpdatedToast);
                  }}
                  aria-label={title}
                />
              </div>
              );
            })}
          </div>

          <Separator />

          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-destructive">{strings.dangerZone}</p>
              <p className="text-xs text-muted-foreground">{strings.deleteAccountDesc}</p>
            </div>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" />
              {strings.deleteAccount}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              {strings.deleteAccountConfirmTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {strings.deleteAccountConfirmDesc}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{strings.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteAccount}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {strings.confirmDelete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 4. Billing and Plan */}
      <Dialog open={openDialog === 'billing'} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{strings.billingAndPlan}</DialogTitle>
            <DialogDescription>{strings.billingDesc}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {PLAN_CATALOG.map((item) => {
              const isCurrent = plan === item.id;
              const isPro = item.id === 'pro';
              const isEnterprise = item.id === 'enterprise';
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-5 flex flex-col gap-4 transition-all ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 shadow-sm ring-1 ring-blue-500/20'
                      : isPro
                        ? 'border-purple-500/50 bg-gradient-to-b from-purple-50/50 to-transparent dark:from-purple-950/25 dark:to-transparent shadow-sm'
                        : 'border-border bg-card'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-base tracking-tight">{item.name}</span>
                      {isCurrent ? (
                        <Badge className="bg-blue-600 text-white text-[10px] px-2 py-0.5 font-semibold">
                          {strings.selectedPlan}
                        </Badge>
                      ) : isPro ? (
                        <Badge className="bg-gradient-to-r from-blue-600 to-purple-600 text-white border-0 text-[10px] px-2 py-0.5 font-semibold">
                          {strings.popularBadge}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-2xl font-extrabold tracking-tight">
                      {item.price}
                      <span className="text-xs font-normal text-muted-foreground ml-0.5">
                        {strings.perMonth}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground leading-relaxed min-h-[2.25rem]">
                      {planDescriptions[item.id]}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant={isCurrent ? 'secondary' : isPro ? 'default' : 'outline'}
                    disabled={isCurrent}
                    onClick={() => handleSwitchPlan(item.id, item.name)}
                    className={
                      isCurrent
                        ? 'w-full font-semibold'
                        : isPro
                          ? 'w-full font-semibold bg-gradient-to-r from-blue-600 to-purple-600 text-white border-0 hover:from-blue-700 hover:to-purple-700 shadow-sm'
                          : isEnterprise
                            ? 'w-full font-semibold border-indigo-300 dark:border-indigo-500/50 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                            : 'w-full font-semibold border-blue-200 hover:bg-blue-50 dark:hover:bg-slate-800'
                    }
                  >
                    {isCurrent ? (
                      <>
                        <Check className="h-3.5 w-3.5 mr-1.5" />
                        {strings.currentPlanLabel}
                      </>
                    ) : (
                      `${strings.getPlanPrefix} ${item.name}`
                    )}
                  </Button>

                  <Separator className="my-0.5" />

                  <div className="space-y-2.5 flex-1">
                    <p className="text-xs font-semibold text-foreground">
                      {planIncludesLabels[item.id]}
                    </p>
                    <ul className="space-y-2">
                      {planFeatures[item.id].map((feature, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 text-xs text-muted-foreground leading-snug"
                        >
                          <span
                            className={`mt-0.5 h-4 w-4 rounded-full flex items-center justify-center shrink-0 ${
                              isCurrent
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
                                : isPro
                                  ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300'
                                  : isEnterprise
                                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                            }`}
                          >
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          <Separator />

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{strings.invoices}</h3>
            {!billingTableReady && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {strings.tableNotReady}
              </div>
            )}
            <div className="rounded-lg border border-border divide-y divide-border">
              {transactions.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground">
                  {strings.noTransactions}
                </p>
              ) : (
                transactions.map((inv) => {
                  const formattedDate = inv.created_at
                    ? new Date(inv.created_at).toLocaleDateString()
                    : '';
                  const formattedPlan =
                    inv.plan.charAt(0).toUpperCase() + inv.plan.slice(1);
                  const formattedAmount = `$${Number(inv.amount || 0).toFixed(2)}`;
                  return (
                    <div
                      key={inv.invoice_number}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{inv.invoice_number}</p>
                        <p className="text-xs text-muted-foreground">
                          {formattedDate} · {formattedPlan}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-semibold">{formattedAmount}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            handleDownloadInvoice(
                              inv.invoice_number,
                              formattedDate,
                              formattedPlan,
                              formattedAmount
                            )
                          }
                          aria-label={`${strings.download} ${inv.invoice_number}`}
                        >
                          <Download className="h-3.5 w-3.5 mr-1" />
                          {strings.download}
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Beta Free Access Popup */}
      <Dialog open={betaPopupOpen} onOpenChange={setBetaPopupOpen}>
        <DialogContent className="sm:max-w-md text-center overflow-visible">
          {confettiPieces.map((piece) => (
            <span
              key={`${confettiBurstKey}-${piece.id}`}
              aria-hidden="true"
              className="animate-confetti-piece"
              style={
                {
                  width: `${piece.width}px`,
                  height: `${piece.round ? piece.width : piece.height}px`,
                  borderRadius: piece.round ? '9999px' : '2px',
                  backgroundColor: piece.color,
                  '--dx': `${piece.dx}px`,
                  '--dy': `${piece.dy}px`,
                  '--rot': `${piece.rot}deg`,
                  '--delay': `${piece.delay}ms`,
                  '--dur': `${piece.dur.toFixed(2)}s`,
                } as React.CSSProperties
              }
            />
          ))}
          <DialogHeader className="items-center space-y-3 pt-2">
            <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-blue-50 to-purple-50 dark:from-blue-950/50 dark:to-purple-950/50 border border-blue-100 dark:border-blue-800 flex items-center justify-center text-3xl shadow-sm">
              🎉
            </div>
            <DialogTitle className="text-xl font-bold text-center">
              🎉 No need to upgrade yet!
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-center text-muted-foreground pt-1">
              Our app is currently in beta 🚀, so you have full access to every
              premium AI features for free ✨
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:justify-center pt-2">
            <Button
              type="button"
              onClick={() => setBetaPopupOpen(false)}
              className="bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:opacity-95 px-6"
            >
              Awesome, thanks!
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. Switch Account */}
      <Dialog open={openDialog === 'switch'} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{strings.switchAccount}</DialogTitle>
            <DialogDescription>{strings.switchAccountDesc}</DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            {accounts.map((acc) => {
              const isActive = acc.id === activeAccount.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    switchAccount(acc.id);
                    toast.success(`${strings.switchedTo} ${acc.name}`);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    isActive
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-border hover:bg-muted/60'
                  }`}
                >
                  <UserAvatar name={acc.name} photoUrl={acc.photoUrl} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{acc.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{acc.email}</p>
                  </div>
                  {isActive && (
                    <Badge className="bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300 border-0 shrink-0">
                      <Check className="h-3 w-3 mr-1" />
                      {strings.active}
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>

          <Separator />

          {!showAddForm ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowAddForm(true)}
              className="w-full"
            >
              <Plus className="h-4 w-4 mr-1.5" />
              {strings.addNewAccount}
            </Button>
          ) : (
            <form onSubmit={handleAddAccount} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-acc-name">{strings.fullName}</Label>
                <Input
                  id="new-acc-name"
                  value={newAccName}
                  onChange={(e) => setNewAccName(e.target.value)}
                  placeholder="Rohan Kulkarni"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-acc-email">{strings.email}</Label>
                <Input
                  id="new-acc-email"
                  type="email"
                  value={newAccEmail}
                  onChange={(e) => setNewAccEmail(e.target.value)}
                  placeholder="rohan@example.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-acc-phone">{strings.phone}</Label>
                <Input
                  id="new-acc-phone"
                  type="tel"
                  value={newAccPhone}
                  onChange={(e) => setNewAccPhone(e.target.value)}
                  placeholder="+91 98765 00000"
                />
              </div>
              {addAccError && <p className="text-xs text-destructive">{addAccError}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowAddForm(false)}>
                  {strings.cancel}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  className="bg-gradient-to-r from-blue-600 to-purple-600 text-white"
                >
                  {strings.addAccount}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 8. Help & Support */}
      <Dialog open={openDialog === 'help'} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{strings.helpAndSupport}</DialogTitle>
            <DialogDescription>{strings.helpDesc}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={faqQuery}
                onChange={(e) => setFaqQuery(e.target.value)}
                placeholder={strings.searchFaqPlaceholder}
                className="pl-9"
                aria-label={strings.searchFaqPlaceholder}
              />
            </div>

            <div className="rounded-lg border border-border divide-y divide-border">
              {filteredFaqs.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground text-center">
                  {strings.noFaqMatch}
                </p>
              ) : (
                filteredFaqs.map((faq, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={faq.q}>
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        aria-expanded={isOpen}
                        className="w-full px-3 py-2.5 text-left text-sm font-medium flex items-center justify-between gap-2 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <span>{faq.q}</span>
                        <span className="text-muted-foreground text-xs">{isOpen ? '−' : '+'}</span>
                      </button>
                      {isOpen && (
                        <p className="px-3 pb-3 text-xs text-muted-foreground leading-relaxed">
                          {faq.a}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <Separator />

          {supportSubmitted ? (
            <div className="rounded-xl bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 p-4 text-center space-y-1.5">
              <CheckCircle2 className="h-8 w-8 text-green-600 mx-auto" />
              <p className="text-sm font-semibold text-green-800 dark:text-green-300">
                {strings.messageSentTitle}
              </p>
              <p className="text-xs text-green-700 dark:text-green-400">
                {strings.messageSentDesc}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onClose}
                className="mt-2"
              >
                {strings.close}
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSupportSubmit} className="space-y-3">
              <h3 className="text-sm font-semibold">{strings.contactSupport}</h3>
              <div className="space-y-1.5">
                <Label htmlFor="sup-subject">{strings.subject}</Label>
                <Input
                  id="sup-subject"
                  value={supportSubject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  disabled={supportSending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-message">{strings.message}</Label>
                <Textarea
                  id="sup-message"
                  rows={3}
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  disabled={supportSending}
                />
              </div>
              {supportError && <p className="text-xs text-destructive">{supportError}</p>}
              <Button
                type="submit"
                disabled={supportSending}
                className="w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white"
              >
                {supportSending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Sending...
                  </>
                ) : (
                  strings.sendMessage
                )}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 9. Sign Out Confirmation */}
      <AlertDialog open={openDialog === 'signout'} onOpenChange={(o) => !o && onClose()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{strings.signOutConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{strings.signOutConfirmDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{strings.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                onClose();
                await onConfirmSignOut();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {strings.signOut}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
