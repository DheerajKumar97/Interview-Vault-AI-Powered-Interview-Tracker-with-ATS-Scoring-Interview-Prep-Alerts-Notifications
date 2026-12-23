export type SupportedLang = 'en' | 'hi' | 'kn';

export interface ProfileMenuStrings {
  appName: string;
  notifications: string;
  markAllRead: string;
  clearAll: string;
  markRead: string;
  noUnread: string;
  noNotifications: string;
  allCaughtUp: string;
  profileMenuLabel: string;
  notificationsLabel: string;
  myProfile: string;
  accountSettings: string;
  billingAndPlan: string;
  switchAccount: string;
  appearance: string;
  language: string;
  helpAndSupport: string;
  signOut: string;
  light: string;
  dark: string;
  system: string;
  english: string;
  hindi: string;
  kannada: string;
  cancel: string;
  saveChanges: string;
  close: string;
  confirm: string;
  active: string;
  // My Profile
  myProfileDesc: string;
  fullName: string;
  email: string;
  phone: string;
  profilePhoto: string;
  uploadPhoto: string;
  removePhoto: string;
  photoUrlPlaceholder: string;
  nameRequired: string;
  validEmailRequired: string;
  validPhoneRequired: string;
  profileUpdated: string;
  // Account Settings
  accountSettingsDesc: string;
  changePassword: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  updatePassword: string;
  passwordTooShort: string;
  passwordsMismatch: string;
  currentPasswordRequired: string;
  passwordUpdated: string;
  notificationPreferences: string;
  emailAlerts: string;
  emailAlertsDesc: string;
  interviewReminders: string;
  interviewRemindersDesc: string;
  weeklyDigest: string;
  weeklyDigestDesc: string;
  marketingUpdates: string;
  marketingUpdatesDesc: string;
  dangerZone: string;
  deleteAccount: string;
  deleteAccountDesc: string;
  deleteAccountConfirmTitle: string;
  deleteAccountConfirmDesc: string;
  confirmDelete: string;
  accountDeleted: string;
  // Billing
  billingDesc: string;
  currentPlanLabel: string;
  perMonth: string;
  switchPlan: string;
  selectedPlan: string;
  planSwitched: string;
  invoices: string;
  noTransactions: string;
  tableNotReady: string;
  download: string;
  invoiceDownloaded: string;
  planFreeDesc: string;
  planProDesc: string;
  planEnterpriseDesc: string;
  // Switch account
  switchAccountDesc: string;
  addNewAccount: string;
  addAccount: string;
  switchedTo: string;
  accountAdded: string;
  // Help & Support
  helpDesc: string;
  searchFaqPlaceholder: string;
  noFaqMatch: string;
  contactSupport: string;
  subject: string;
  message: string;
  sendMessage: string;
  messageSentTitle: string;
  messageSentDesc: string;
  subjectMessageRequired: string;
  // Sign out
  signOutConfirmTitle: string;
  signOutConfirmDesc: string;
  signedOutToast: string;
  themeChangedToast: string;
  languageChangedToast: string;
  markedReadToast: string;
  allMarkedReadToast: string;
  allClearedToast: string;
  toggleUpdatedToast: string;
  // FAQs
  faq1Q: string;
  faq1A: string;
  faq2Q: string;
  faq2A: string;
  faq3Q: string;
  faq3A: string;
  faq4Q: string;
  faq4A: string;
}

export const PROFILE_TRANSLATIONS: Record<SupportedLang, ProfileMenuStrings> = {
  en: {
    appName: 'Interview Vault',
    notifications: 'Notifications',
    markAllRead: 'Mark all read',
    clearAll: 'Clear all',
    markRead: 'Mark as read',
    noUnread: 'All notifications read',
    noNotifications: 'No notifications yet',
    allCaughtUp: "You're all caught up!",
    profileMenuLabel: 'Open profile menu',
    notificationsLabel: 'Open notifications',
    myProfile: 'My profile',
    accountSettings: 'Account settings',
    billingAndPlan: 'Billing and plan',
    switchAccount: 'Switch account',
    appearance: 'Appearance',
    language: 'Language',
    helpAndSupport: 'Help and support',
    signOut: 'Sign out',
    light: 'Light',
    dark: 'Dark',
    system: 'System',
    english: 'English',
    hindi: 'हिन्दी',
    kannada: 'ಕನ್ನಡ',
    cancel: 'Cancel',
    saveChanges: 'Save changes',
    close: 'Close',
    confirm: 'Confirm',
    active: 'Active',
    myProfileDesc: 'Update your personal information and profile photo.',
    fullName: 'Full name',
    email: 'Email address',
    phone: 'Phone number',
    profilePhoto: 'Profile photo',
    uploadPhoto: 'Upload photo',
    removePhoto: 'Remove',
    photoUrlPlaceholder: 'Or paste an image URL (https://...)',
    nameRequired: 'Full name is required (min 2 characters).',
    validEmailRequired: 'Please enter a valid email address.',
    validPhoneRequired: 'Enter a valid phone number (7–15 digits).',
    profileUpdated: 'Profile updated successfully.',
    accountSettingsDesc: 'Manage your password, notifications, and account status.',
    changePassword: 'Change password',
    currentPassword: 'Current password',
    newPassword: 'New password',
    confirmPassword: 'Confirm new password',
    updatePassword: 'Update password',
    passwordTooShort: 'New password must be at least 8 characters.',
    passwordsMismatch: 'New password and confirmation do not match.',
    currentPasswordRequired: 'Please enter your current password.',
    passwordUpdated: 'Password updated successfully.',
    notificationPreferences: 'Notification preferences',
    emailAlerts: 'Email alerts',
    emailAlertsDesc: 'Get notified on status changes and updates.',
    interviewReminders: 'Interview reminders',
    interviewRemindersDesc: 'Receive reminders 24h before scheduled rounds.',
    weeklyDigest: 'Weekly digest',
    weeklyDigestDesc: 'Summary of applications and funnel metrics.',
    marketingUpdates: 'Product tips & updates',
    marketingUpdatesDesc: 'Occasional news about Interview Vault features.',
    dangerZone: 'Danger zone',
    deleteAccount: 'Delete account',
    deleteAccountDesc: 'Permanently remove this account and all mock profile data.',
    deleteAccountConfirmTitle: 'Delete your account?',
    deleteAccountConfirmDesc: 'This action cannot be undone for the selected profile.',
    confirmDelete: 'Yes, delete account',
    accountDeleted: 'Account removed.',
    billingDesc: 'View your active subscription, switch plans, and download invoices.',
    currentPlanLabel: 'Current Plan',
    perMonth: '/month',
    switchPlan: 'Switch to plan',
    selectedPlan: 'Current',
    planSwitched: 'Switched plan to',
    invoices: 'Payment Transactions',
    noTransactions: 'No payment transactions yet. You are on the Free plan.',
    tableNotReady: 'Run supabase/migrations/20261223_create_payment_transactions.sql in Supabase SQL Editor to enable transaction logging.',
    download: 'Download',
    invoiceDownloaded: 'Downloaded invoice',
    planFreeDesc: 'Track up to 25 applications and basic analytics.',
    planProDesc: 'Unlimited applications, AI KPI insights & interview prep.',
    planEnterpriseDesc: 'Priority support, team workspace & custom reports.',
    switchAccountDesc: 'Switch between saved accounts or add a new one.',
    addNewAccount: 'Add new account',
    addAccount: 'Add account',
    switchedTo: 'Switched account to',
    accountAdded: 'Account added and activated.',
    helpDesc: 'Search common questions or send our support team a message.',
    searchFaqPlaceholder: 'Search FAQs...',
    noFaqMatch: 'No matching FAQs found.',
    contactSupport: 'Contact support',
    subject: 'Subject',
    message: 'Message',
    sendMessage: 'Send message',
    messageSentTitle: 'Message sent!',
    messageSentDesc: 'Thanks for reaching out. Our team will respond within 24 hours.',
    subjectMessageRequired: 'Please enter both a subject and a message.',
    signOutConfirmTitle: 'Sign out of Interview Vault?',
    signOutConfirmDesc: 'You will be returned to the sign-in screen where you can log back in anytime.',
    signedOutToast: 'Signed out successfully.',
    themeChangedToast: 'Appearance updated to',
    languageChangedToast: 'Language changed to',
    markedReadToast: 'Notification marked as read.',
    allMarkedReadToast: 'All notifications marked as read.',
    allClearedToast: 'All notifications cleared.',
    toggleUpdatedToast: 'Notification preference updated.',
    faq1Q: 'How do I update my profile photo?',
    faq1A: 'Open the profile menu, click My profile, then upload an image or paste an image URL and click Save changes.',
    faq2Q: 'How does the AI model fallback work?',
    faq2A: 'Interview Vault automatically switches to the next configured OpenAI model if the primary model is unavailable or deprecated.',
    faq3Q: 'Can I switch plans or download invoices?',
    faq3A: 'Yes. Open Billing and plan from the profile menu to change plans instantly and download any sample invoice.',
    faq4Q: 'Are my changes saved when I navigate?',
    faq4A: 'Yes. Profile edits, theme, language, plan selection, and notification read states are saved locally across page navigation.',
  },
  hi: {
    appName: 'इंटरव्यू वॉल्ट',
    notifications: 'सूचनाएं',
    markAllRead: 'सभी पढ़ी हुई चिह्नित करें',
    clearAll: 'सभी साफ करें',
    markRead: 'पढ़ी हुई चिह्नित करें',
    noUnread: 'सभी सूचनाएं पढ़ ली गई हैं',
    noNotifications: 'अभी कोई सूचना नहीं है',
    allCaughtUp: 'आप पूरी तरह अपडेट हैं!',
    profileMenuLabel: 'प्रोफ़ाइल मेनू खोलें',
    notificationsLabel: 'सूचनाएं खोलें',
    myProfile: 'मेरी प्रोफ़ाइल',
    accountSettings: 'खाता सेटिंग्स',
    billingAndPlan: 'बिलिंग और प्लान',
    switchAccount: 'खाता बदलें',
    appearance: 'दिखावट',
    language: 'भाषा',
    helpAndSupport: 'सहायता और समर्थन',
    signOut: 'साइन आउट',
    light: 'लाइट',
    dark: 'डार्क',
    system: 'सिस्टम',
    english: 'English',
    hindi: 'हिन्दी',
    kannada: 'ಕನ್ನಡ',
    cancel: 'रद्द करें',
    saveChanges: 'बदलाव सहेजें',
    close: 'बंद करें',
    confirm: 'पुष्टि करें',
    active: 'सक्रिय',
    myProfileDesc: 'अपनी व्यक्तिगत जानकारी और प्रोफ़ाइल फ़ोटो अपडेट करें।',
    fullName: 'पूरा नाम',
    email: 'ईमेल पता',
    phone: 'फ़ोन नंबर',
    profilePhoto: 'प्रोफ़ाइल फ़ोटो',
    uploadPhoto: 'फ़ोटो अपलोड करें',
    removePhoto: 'हटाएं',
    photoUrlPlaceholder: 'या इमेज URL पेस्ट करें (https://...)',
    nameRequired: 'पूरा नाम आवश्यक है (न्यूनतम 2 अक्षर)।',
    validEmailRequired: 'कृपया एक मान्य ईमेल पता दर्ज करें।',
    validPhoneRequired: 'कृपया एक मान्य फ़ोन नंबर दर्ज करें (7–15 अंक)।',
    profileUpdated: 'प्रोफ़ाइल सफलतापूर्वक अपडेट की गई।',
    accountSettingsDesc: 'अपना पासवर्ड, सूचनाएं और खाता स्थिति प्रबंधित करें।',
    changePassword: 'पासवर्ड बदलें',
    currentPassword: 'वर्तमान पासवर्ड',
    newPassword: 'नया पासवर्ड',
    confirmPassword: 'नए पासवर्ड की पुष्टि करें',
    updatePassword: 'पासवर्ड अपडेट करें',
    passwordTooShort: 'नया पासवर्ड कम से कम 8 अक्षरों का होना चाहिए।',
    passwordsMismatch: 'नया पासवर्ड और पुष्टि मेल नहीं खाते।',
    currentPasswordRequired: 'कृपया अपना वर्तमान पासवर्ड दर्ज करें।',
    passwordUpdated: 'पासवर्ड सफलतापूर्वक अपडेट किया गया।',
    notificationPreferences: 'सूचना प्राथमिकताएं',
    emailAlerts: 'ईमेल अलर्ट',
    emailAlertsDesc: 'स्थिति बदलाव और अपडेट पर सूचना प्राप्त करें।',
    interviewReminders: 'इंटरव्यू रिमाइंडर',
    interviewRemindersDesc: 'निर्धारित राउंड से 24 घंटे पहले रिमाइंडर पाएं।',
    weeklyDigest: 'साप्ताहिक सारांश',
    weeklyDigestDesc: 'आवेदनों और फ़नल मेट्रिक्स का सारांश।',
    marketingUpdates: 'उत्पाद सुझाव और अपडेट',
    marketingUpdatesDesc: 'इंटरव्यू वॉल्ट सुविधाओं के बारे में समाचार।',
    dangerZone: 'खतरा क्षेत्र',
    deleteAccount: 'खाता हटाएं',
    deleteAccountDesc: 'इस खाते और प्रोफ़ाइल डेटा को स्थायी रूप से हटाएं।',
    deleteAccountConfirmTitle: 'अपना खाता हटाएं?',
    deleteAccountConfirmDesc: 'चयनित प्रोफ़ाइल के लिए यह क्रिया पूर्ववत नहीं की जा सकती।',
    confirmDelete: 'हाँ, खाता हटाएं',
    accountDeleted: 'खाता हटा दिया गया।',
    billingDesc: 'अपनी सक्रिय सदस्यता देखें, प्लान बदलें और चालान डाउनलोड करें।',
    currentPlanLabel: 'वर्तमान प्लान',
    perMonth: '/माह',
    switchPlan: 'प्लान चुनें',
    selectedPlan: 'वर्तमान',
    planSwitched: 'प्लान बदला गया:',
    invoices: 'भुगतान लेनदेन',
    noTransactions: 'अभी कोई भुगतान लेनदेन नहीं है। आप फ्री प्लान पर हैं।',
    tableNotReady: 'लेनदेन लॉगिंग सक्षम करने के लिए Supabase SQL Editor में 20261223_create_payment_transactions.sql चलाएं।',
    download: 'डाउनलोड',
    invoiceDownloaded: 'चालान डाउनलोड हुआ:',
    planFreeDesc: '25 आवेदन और बुनियादी विश्लेषण ट्रैक करें।',
    planProDesc: 'असीमित आवेदन, AI KPI अंतर्दृष्टि और इंटरव्यू तैयारी।',
    planEnterpriseDesc: 'प्राथमिकता समर्थन, टीम वर्कस्पेस और कस्टम रिपोर्ट।',
    switchAccountDesc: 'सहेजे गए खातों के बीच स्विच करें या नया जोड़ें।',
    addNewAccount: 'नया खाता जोड़ें',
    addAccount: 'खाता जोड़ें',
    switchedTo: 'खाता बदला गया:',
    accountAdded: 'खाता जोड़ा और सक्रिय किया गया।',
    helpDesc: 'सामान्य प्रश्न खोजें या हमारी सहायता टीम को संदेश भेजें।',
    searchFaqPlaceholder: 'FAQ खोजें...',
    noFaqMatch: 'कोई मिलान FAQ नहीं मिला।',
    contactSupport: 'सहायता से संपर्क करें',
    subject: 'विषय',
    message: 'संदेश',
    sendMessage: 'संदेश भेजें',
    messageSentTitle: 'संदेश भेजा गया!',
    messageSentDesc: 'संपर्क करने के लिए धन्यवाद। हमारी टीम 24 घंटे में जवाब देगी।',
    subjectMessageRequired: 'कृपया विषय और संदेश दोनों दर्ज करें।',
    signOutConfirmTitle: 'इंटरव्यू वॉल्ट से साइन आउट करें?',
    signOutConfirmDesc: 'आपको साइन-इन स्क्रीन पर वापस भेजा जाएगा।',
    signedOutToast: 'सफलतापूर्वक साइन आउट किया गया।',
    themeChangedToast: 'दिखावट अपडेट की गई:',
    languageChangedToast: 'भाषा बदली गई:',
    markedReadToast: 'सूचना पढ़ी हुई चिह्नित की गई।',
    allMarkedReadToast: 'सभी सूचनाएं पढ़ी हुई चिह्नित की गईं।',
    allClearedToast: 'सभी सूचनाएं हटा दी गईं।',
    toggleUpdatedToast: 'सूचना प्राथमिकता अपडेट की गई।',
    faq1Q: 'मैं अपनी प्रोफ़ाइल फ़ोटो कैसे अपडेट करूं?',
    faq1A: 'प्रोफ़ाइल मेनू खोलें, मेरी प्रोफ़ाइल चुनें, फिर इमेज अपलोड करें या URL पेस्ट करें और सहेजें पर क्लिक करें।',
    faq2Q: 'AI मॉडल फ़ॉलबैक कैसे काम करता है?',
    faq2A: 'यदि प्राथमिक मॉडल अनुपलब्ध हो तो इंटरव्यू वॉल्ट स्वचालित रूप से अगले मॉडल पर स्विच हो जाता है।',
    faq3Q: 'क्या मैं प्लान बदल और चालान डाउनलोड कर सकता हूँ?',
    faq3A: 'हाँ। बिलिंग और प्लान से तुरंत प्लान बदलें और नमूना चालान डाउनलोड करें।',
    faq4Q: 'क्या पेज बदलने पर मेरे बदलाव सहेजे रहते हैं?',
    faq4A: 'हाँ। प्रोफ़ाइल, थीम, भाषा, प्लान और सूचनाएं स्थानीय रूप से सहेजी जाती हैं।',
  },
  kn: {
    appName: 'ಇಂಟರ್ವ್ಯೂ ವಾಲ್ಟ್',
    notifications: 'ಅಧಿಸೂಚನೆಗಳು',
    markAllRead: 'ಎಲ್ಲಾ ಓದಿದೆ ಎಂದು ಗುರುತಿಸಿ',
    clearAll: 'ಎಲ್ಲಾ ತೆರವುಗೊಳಿಸಿ',
    markRead: 'ಓದಿದೆ ಎಂದು ಗುರುತಿಸಿ',
    noUnread: 'ಎಲ್ಲಾ ಅಧಿಸೂಚನೆಗಳು ಓದಲಾಗಿದೆ',
    noNotifications: 'ಇನ್ನೂ ಯಾವುದೇ ಅಧಿಸೂಚನೆಗಳಿಲ್ಲ',
    allCaughtUp: 'ನೀವು ಎಲ್ಲವನ್ನೂ ನೋಡಿದ್ದೀರಿ!',
    profileMenuLabel: 'ಪ್ರೊಫೈಲ್ ಮೆನು ತೆರೆಯಿರಿ',
    notificationsLabel: 'ಅಧಿಸೂಚನೆಗಳನ್ನು ತೆರೆಯಿರಿ',
    myProfile: 'ನನ್ನ ಪ್ರೊಫೈಲ್',
    accountSettings: 'ಖಾತೆ ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    billingAndPlan: 'ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಯೋಜನೆ',
    switchAccount: 'ಖಾತೆ ಬದಲಾಯಿಸಿ',
    appearance: 'ರೂಪ',
    language: 'ಭಾಷೆ',
    helpAndSupport: 'ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ',
    signOut: 'ಸೈನ್ ಔಟ್',
    light: 'ಲೈಟ್',
    dark: 'ಡಾರ್ಕ್',
    system: 'ಸಿಸ್ಟಮ್',
    english: 'English',
    hindi: 'हिन्दी',
    kannada: 'ಕನ್ನಡ',
    cancel: 'ರದ್ದುಮಾಡಿ',
    saveChanges: 'ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ',
    close: 'ಮುಚ್ಚಿ',
    confirm: 'ದೃಢೀಕರಿಸಿ',
    active: 'ಸಕ್ರಿಯ',
    myProfileDesc: 'ನಿಮ್ಮ ವೈಯಕ್ತಿಕ ವಿವರಗಳು ಮತ್ತು ಪ್ರೊಫೈಲ್ ಫೋಟೋವನ್ನು ನವೀಕರಿಸಿ.',
    fullName: 'ಪೂರ್ಣ ಹೆಸರು',
    email: 'ಇಮೇಲ್ ವಿಳಾಸ',
    phone: 'ಫೋನ್ ಸಂಖ್ಯೆ',
    profilePhoto: 'ಪ್ರೊಫೈಲ್ ಫೋಟೋ',
    uploadPhoto: 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    removePhoto: 'ತೆಗೆದುಹಾಕಿ',
    photoUrlPlaceholder: 'ಅಥವಾ ಚಿತ್ರದ URL ಪೇಸ್ಟ್ ಮಾಡಿ (https://...)',
    nameRequired: 'ಪೂರ್ಣ ಹೆಸರು ಅಗತ್ಯವಿದೆ (ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳು).',
    validEmailRequired: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸ ನಮೂದಿಸಿ.',
    validPhoneRequired: 'ಮಾನ್ಯ ಫೋನ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ (7–15 ಅಂಕೆಗಳು).',
    profileUpdated: 'ಪ್ರೊಫೈಲ್ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.',
    accountSettingsDesc: 'ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್, ಅಧಿಸೂಚನೆಗಳು ಮತ್ತು ಖಾತೆ ಸ್ಥಿತಿಯನ್ನು ನಿರ್ವಹಿಸಿ.',
    changePassword: 'ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಯಿಸಿ',
    currentPassword: 'ಪ್ರಸ್ತುತ ಪಾಸ್‌ವರ್ಡ್',
    newPassword: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್',
    confirmPassword: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ',
    updatePassword: 'ಪಾಸ್‌ವರ್ಡ್ ನವೀಕರಿಸಿ',
    passwordTooShort: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.',
    passwordsMismatch: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಮತ್ತು ದೃಢೀಕರಣ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.',
    currentPasswordRequired: 'ದಯವಿಟ್ಟು ಪ್ರಸ್ತುತ ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.',
    passwordUpdated: 'ಪಾಸ್‌ವರ್ಡ್ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.',
    notificationPreferences: 'ಅಧಿಸೂಚನೆ ಆದ್ಯತೆಗಳು',
    emailAlerts: 'ಇಮೇಲ್ ಎಚ್ಚರಿಕೆಗಳು',
    emailAlertsDesc: 'ಸ್ಥಿತಿ ಬದಲಾವಣೆಗಳ ಕುರಿತು ತಿಳಿಯಿರಿ.',
    interviewReminders: 'ಸಂದರ್ಶನ ಜ್ಞಾಪನೆಗಳು',
    interviewRemindersDesc: 'ನಿಗದಿತ ಸುತ್ತಿನ 24 ಗಂಟೆ ಮುಂಚೆ ಜ್ಞಾಪನೆ ಪಡೆಯಿರಿ.',
    weeklyDigest: 'ವಾರದ ಸಾರಾಂಶ',
    weeklyDigestDesc: 'ಅರ್ಜಿಗಳು ಮತ್ತು ಫನೆಲ್ ಅಂಕಿಅಂಶಗಳ ಸಾರಾಂಶ.',
    marketingUpdates: 'ಉತ್ಪನ್ನ ಸಲಹೆಗಳು ಮತ್ತು ನವೀಕರಣಗಳು',
    marketingUpdatesDesc: 'ಇಂಟರ್ವ್ಯೂ ವಾಲ್ಟ್ ಹೊಸ ವೈಶಿಷ್ಟ್ಯಗಳ ಮಾಹಿತಿ.',
    dangerZone: 'ಅಪಾಯ ವಲಯ',
    deleteAccount: 'ಖಾತೆ ಅಳಿಸಿ',
    deleteAccountDesc: 'ಈ ಖಾತೆ ಮತ್ತು ಪ್ರೊಫೈಲ್ ಡೇಟಾವನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಿ.',
    deleteAccountConfirmTitle: 'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಅಳಿಸಬೇಕೇ?',
    deleteAccountConfirmDesc: 'ಆಯ್ಕೆ ಮಾಡಿದ ಪ್ರೊಫೈಲ್‌ಗೆ ಈ ಕ್ರಿಯೆಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗುವುದಿಲ್ಲ.',
    confirmDelete: 'ಹೌದು, ಖಾತೆ ಅಳಿಸಿ',
    accountDeleted: 'ಖಾತೆ ತೆಗೆದುಹಾಕಲಾಗಿದೆ.',
    billingDesc: 'ನಿಮ್ಮ ಸಕ್ರಿಯ ಯೋಜನೆಯನ್ನು ನೋಡಿ, ಬದಲಾಯಿಸಿ ಮತ್ತು ಇನ್‌ವಾಯ್ಸ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ.',
    currentPlanLabel: 'ಪ್ರಸ್ತುತ ಯೋಜನೆ',
    perMonth: '/ತಿಂಗಳು',
    switchPlan: 'ಯೋಜನೆ ಬದಲಿಸಿ',
    selectedPlan: 'ಪ್ರಸ್ತುತ',
    planSwitched: 'ಯೋಜನೆ ಬದಲಾಯಿಸಲಾಗಿದೆ:',
    invoices: 'ಪಾವತಿ ವಹಿವಾಟುಗಳು',
    noTransactions: 'ಇನ್ನೂ ಯಾವುದೇ ಪಾವತಿ ವಹಿವಾಟುಗಳಿಲ್ಲ. ನೀವು ಉಚಿತ ಯೋಜನೆಯಲ್ಲಿದ್ದೀರಿ.',
    tableNotReady: 'ವಹಿವಾಟು ಲಾಗಿಂಗ್ ಸಕ್ರಿಯಗೊಳಿಸಲು Supabase SQL Editor ನಲ್ಲಿ 20261223_create_payment_transactions.sql ರನ್ ಮಾಡಿ.',
    download: 'ಡೌನ್‌ಲೋಡ್',
    invoiceDownloaded: 'ಇನ್‌ವಾಯ್ಸ್ ಡೌನ್‌ಲೋಡ್ ಆಗಿದೆ:',
    planFreeDesc: '25 ಅರ್ಜಿಗಳು ಮತ್ತು ಮೂಲಭೂತ ವಿಶ್ಲೇಷಣೆ.',
    planProDesc: 'ಅನಿಯಮಿತ ಅರ್ಜಿಗಳು, AI KPI ಒಳನೋಟಗಳು ಮತ್ತು ತಯಾರಿ.',
    planEnterpriseDesc: 'ಆದ್ಯತಾ ಬೆಂಬಲ, ತಂಡದ ಕಾರ್ಯಸ್ಥಳ ಮತ್ತು ಕಸ್ಟಮ್ ವರದಿಗಳು.',
    switchAccountDesc: 'ಉಳಿಸಿದ ಖಾತೆಗಳ ನಡುವೆ ಬದಲಿಸಿ ಅಥವಾ ಹೊಸದು ಸೇರಿಸಿ.',
    addNewAccount: 'ಹೊಸ ಖಾತೆ ಸೇರಿಸಿ',
    addAccount: 'ಖಾತೆ ಸೇರಿಸಿ',
    switchedTo: 'ಖಾತೆ ಬದಲಾಯಿಸಲಾಗಿದೆ:',
    accountAdded: 'ಖಾತೆ ಸೇರಿಸಲಾಗಿದೆ ಮತ್ತು ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ.',
    helpDesc: 'ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳನ್ನು ಹುಡುಕಿ ಅಥವಾ ಬೆಂಬಲ ತಂಡಕ್ಕೆ ಸಂದೇಶ ಕಳುಹಿಸಿ.',
    searchFaqPlaceholder: 'FAQ ಹುಡುಕಿ...',
    noFaqMatch: 'ಯಾವುದೇ FAQ ಕಂಡುಬಂದಿಲ್ಲ.',
    contactSupport: 'ಬೆಂಬಲವನ್ನು ಸಂಪರ್ಕಿಸಿ',
    subject: 'ವಿಷಯ',
    message: 'ಸಂದೇಶ',
    sendMessage: 'ಸಂದೇಶ ಕಳುಹಿಸಿ',
    messageSentTitle: 'ಸಂದೇಶ ಕಳುಹಿಸಲಾಗಿದೆ!',
    messageSentDesc: 'ಸಂಪರ್ಕಿಸಿದ್ದಕ್ಕಾಗಿ ಧನ್ಯವಾದಗಳು. 24 ಗಂಟೆಗಳಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇವೆ.',
    subjectMessageRequired: 'ದಯವಿಟ್ಟು ವಿಷಯ ಮತ್ತು ಸಂದೇಶ ಎರಡನ್ನೂ ನಮೂದಿಸಿ.',
    signOutConfirmTitle: 'ಇಂಟರ್ವ್ಯೂ ವಾಲ್ಟ್‌ನಿಂದ ಸೈನ್ ಔಟ್ ಮಾಡಬೇಕೇ?',
    signOutConfirmDesc: 'ನಿಮ್ಮನ್ನು ಸೈನ್-ಇನ್ ಪರದೆಗೆ ಹಿಂತಿರುಗಿಸಲಾಗುತ್ತದೆ.',
    signedOutToast: 'ಯಶಸ್ವಿಯಾಗಿ ಸೈನ್ ಔಟ್ ಮಾಡಲಾಗಿದೆ.',
    themeChangedToast: 'ರೂಪ ನವೀಕರಿಸಲಾಗಿದೆ:',
    languageChangedToast: 'ಭಾಷೆ ಬದಲಾಯಿಸಲಾಗಿದೆ:',
    markedReadToast: 'ಅಧಿಸೂಚನೆಯನ್ನು ಓದಿದೆ ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ.',
    allMarkedReadToast: 'ಎಲ್ಲಾ ಅಧಿಸೂಚನೆಗಳನ್ನು ಓದಿದೆ ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ.',
    allClearedToast: 'ಎಲ್ಲಾ ಅಧಿಸೂಚನೆಗಳನ್ನು ತೆರವುಗೊಳಿಸಲಾಗಿದೆ.',
    toggleUpdatedToast: 'ಅಧಿಸೂಚನೆ ಆದ್ಯತೆ ನವೀಕರಿಸಲಾಗಿದೆ.',
    faq1Q: 'ನನ್ನ ಪ್ರೊಫೈಲ್ ಫೋಟೋವನ್ನು ಹೇಗೆ ನವೀಕರಿಸುವುದು?',
    faq1A: 'ಪ್ರೊಫೈಲ್ ಮೆನುವಿನಲ್ಲಿ ನನ್ನ ಪ್ರೊಫೈಲ್ ತೆರೆದು ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ ಅಥವಾ URL ಪೇಸ್ಟ್ ಮಾಡಿ ಉಳಿಸಿ.',
    faq2Q: 'AI ಮಾದರಿ ಫಾಲ್‌ಬ್ಯಾಕ್ ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ?',
    faq2A: 'ಪ್ರಾಥಮಿಕ ಮಾದರಿ ಲಭ್ಯವಿಲ್ಲದಿದ್ದಾಗ ಇಂಟರ್ವ್ಯೂ ವಾಲ್ಟ್ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಮುಂದಿನ ಮಾದರಿಗೆ ಬದಲಾಗುತ್ತದೆ.',
    faq3Q: 'ನಾನು ಯೋಜನೆ ಬದಲಾಯಿಸಿ ಇನ್‌ವಾಯ್ಸ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಬಹುದೇ?',
    faq3A: 'ಹೌದು. ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಯೋಜನೆ ವಿಭಾಗದಲ್ಲಿ ಯೋಜನೆ ಬದಲಿಸಿ ಮತ್ತು ಇನ್‌ವಾಯ್ಸ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ.',
    faq4Q: 'ಪುಟ ಬದಲಾಯಿಸಿದಾಗ ನನ್ನ ಬದಲಾವಣೆಗಳು ಉಳಿಯುತ್ತವೆಯೇ?',
    faq4A: 'ಹೌದು. ಪ್ರೊಫೈಲ್, ಥೀಮ್, ಭಾಷೆ, ಯೋಜನೆ ಮತ್ತು ಅಧಿಸೂಚನೆಗಳು ಸ್ಥಳೀಯವಾಗಿ ಉಳಿಯುತ್ತವೆ.',
  },
};

export function getProfileStrings(langCode: string): ProfileMenuStrings {
  if (langCode === 'hi') return PROFILE_TRANSLATIONS.hi;
  if (langCode === 'kn') return PROFILE_TRANSLATIONS.kn;
  return PROFILE_TRANSLATIONS.en;
}

export function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
