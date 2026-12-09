import { useState, type ChangeEvent, type ReactNode, type RefObject } from 'react';
import { Bell, Car, CreditCard, Settings } from 'lucide-react';
import { useLocalAuth, type WaselUser } from '../../contexts/LocalAuth';
import { createSupportTicket } from '../../services/supportInbox';
import { startTrustPhoneVerification } from '../../services/trustCenter';
import { sanitizeText } from '../../utils/sanitize';
import { C,  F  } from '../../utils/wasel-ds';
import { buildProfileExportPayload, normalizeProfilePhone } from './profileUtils';

export const PROFILE_BG = 'var(--background)';
export const PROFILE_BORDER = 'var(--border)';
export const PROFILE_CYAN = 'var(--primary)';
export const PROFILE_FONT = F;

export type SavingField = 'name' | 'phone' | 'photo' | null;

export interface ProfileStatusChip {
  label: string;
  color: string;
}

export interface ProfileQuickAction {
  label: string;
  detail: string;
  icon: ReactNode;
  color: string;
  onClick: () => void;
}

export interface ProfileVerificationItem {
  label: string;
  status: string;
  color: string;
}

interface NotificationSupport {
  isSupported: boolean;
  permission: NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
}

interface UseProfilePageControllerArgs {
  user: WaselUser;
  ar: boolean;
  nav: (path: string) => void;
  updateProfile: (updates: Record<string, unknown>) => Promise<{ error: unknown }>;
  refreshProfile: () => Promise<void>;
  updateUser: (updates: Partial<WaselUser>) => void;
  notificationSupport: NotificationSupport;
  showToast: (message: string) => void;
  signOut: () => Promise<void>;
  photoInputRef: RefObject<HTMLInputElement | null>;
}

async function readAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const avatarUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!avatarUrl?.startsWith('data:image/')) {
        reject(new Error('invalid-image'));
        return;
      }
      resolve(avatarUrl);
    };
    reader.onerror = () => reject(new Error('invalid-image'));
    reader.readAsDataURL(file);
  });
}

async function refreshProfileSafely(refreshProfile: () => Promise<void>): Promise<void> {
  try {
    await refreshProfile();
  } catch (error) {
    console.warn('[Profile] profile refresh failed after phone update:', error);
  }
}

function getWalletStatus(user: WaselUser, ar: boolean): ProfileStatusChip {
  if (user.walletStatus === 'closed') {return { label: ar ? 'مغلقة' : 'Closed', color: 'var(--destructive)' };}
  if (user.walletStatus === 'frozen') {return { label: ar ? 'مجمّد' : 'Frozen', color: 'var(--destructive)' };}
  if (user.walletStatus === 'limited') {return { label: ar ? 'محدود' : 'Limited', color: C.gold };}
  return { label: ar ? 'نشط' : 'Active', color: C.green };
}

function getPermissionStatus(support: NotificationSupport, ar: boolean): ProfileStatusChip {
  if (!support.isSupported) {return { label: ar ? 'غير مدعوم' : 'Unsupported', color: 'var(--muted-foreground)' };}
  if (support.permission === 'granted') {return { label: ar ? 'مفعل' : 'Enabled', color: C.green };}
  if (support.permission === 'denied') {return { label: ar ? 'محظور' : 'Blocked', color: 'var(--destructive)' };}
  return { label: ar ? 'غير مفعل' : 'Not enabled', color: C.gold };
}

function getTrustTier(trustScore: number, ar: boolean) {
  if (trustScore >= 90) {return ar ? 'ثقة عالية' : 'High trust';}
  if (trustScore >= 75) {return ar ? 'ثقة قوية' : 'Strong trust';}
  return ar ? 'بحاجة تعزيز' : 'Needs strengthening';
}

function getJoinedText(joinedAt: string | undefined, ar: boolean) {
  const joinedDate = joinedAt ? new Date(joinedAt) : null;
  if (joinedDate && !Number.isNaN(joinedDate.getTime())) {
    return joinedDate.toLocaleDateString('en-JO', { month: 'short', year: 'numeric' });
  }
  return ar ? 'حساب جديد' : 'New account';
}

function getRoleLabel(role: WaselUser['role'], ar: boolean) {
  if (role === 'driver') {return ar ? 'سائق' : 'Driver';}
  if (role === 'both') {return ar ? 'سائق + راكب' : 'Driver + Rider';}
  if (role === 'admin') {return ar ? 'مسؤول النظام' : 'Administrator';}
  if (role === 'support') {return ar ? 'الدعم' : 'Support';}
  if (role === 'operator') {return ar ? 'مشغّل' : 'Operator';}
  if (role === 'finance') {return ar ? 'المالية' : 'Finance';}
  if (role === 'trust') {return ar ? 'الثقة والسلامة' : 'Trust & Safety';}
  return ar ? 'راكب' : 'Rider';
}

function buildVerificationItems(user: WaselUser, ar: boolean): ProfileVerificationItem[] {
  return [
    {
      label: ar ? 'البريد الإلكتروني' : 'Email',
      status: user.emailVerified
        ? ar ? 'مؤكد' : 'Verified'
        : ar ? 'غير مؤكد' : 'Needs confirmation',
      color: user.emailVerified ? C.green : C.gold,
    },
    {
      label: ar ? 'رقم الهاتف' : 'Phone',
      status: user.phoneVerified
        ? ar ? 'مؤكد' : 'Verified'
        : user.phone
          ? ar ? 'مضاف بانتظار التأكيد' : 'Added, pending confirmation'
          : ar ? 'غير مضاف' : 'Not added',
      color: user.phoneVerified ? C.green : C.gold,
    },
  ];
}

function buildQuickActions(
  ar: boolean,
  nav: (path: string) => void,
  handleNotificationSetup: () => Promise<void>,
): ProfileQuickAction[] {
  return [
    {
      label: ar ? 'مركز رحلاتي' : 'My Trips Hub',
      detail: ar ? 'أدر حجوزاتك والرحلات القادمة من مكان واحد.' : 'Trips and bookings in one place.',
      icon: <Car size={18} />,
      color: PROFILE_CYAN,
      onClick: () => nav('/app/my-trips'),
    },
    {
      label: ar ? 'المحفظة والدفع' : 'Wallet & Payments',
      detail: ar ? 'راقب الرصيد والمدفوعات وميزات واصل.' : 'Balance and payments.',
      icon: <CreditCard size={18} />,
      color: C.gold,
      onClick: () => nav('/app/wallet'),
    },
    {
      label: ar ? 'مركز الإشعارات' : 'Notification Center',
      detail: ar ? 'ثبت التنبيهات المهمة للحجوزات والرحلات والطرود.' : 'Trip and account alerts.',
      icon: <Bell size={18} />,
      color: C.green,
      onClick: () => { void handleNotificationSetup(); },
    },
    {
      label: ar ? 'إعدادات الحساب' : 'Account Settings',
      detail: ar ? 'حدّث لغتك وتفضيلاتك وأمان حسابك.' : 'Language, preferences, and security.',
      icon: <Settings size={18} />,
      color: C.purple,
      onClick: () => nav('/app/settings?section=account'),
    },
  ];
}

export function useProfilePageController({
  user,
  ar,
  nav,
  updateProfile,
  refreshProfile,
  notificationSupport,
  showToast,
  signOut,
  photoInputRef,
}: UseProfilePageControllerArgs) {
  const { updateUser: updateLocalUser } = useLocalAuth();
  void photoInputRef;
  const [editingField, setEditingField] = useState<'name' | 'phone' | null>(null);
  const [nameInput, setNameInput] = useState(user.name ?? '');
  const [phoneInput, setPhoneInput] = useState(user.phone ?? '');
  const [savingField, setSavingField] = useState<SavingField>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const handleSaveName = async () => {
    const clean = sanitizeText(nameInput.trim());
    if (!clean || clean === user.name) {
      setEditingField(null);
      return;
    }

    setSavingField('name');
    const { error } = await updateProfile({ full_name: clean });
    setSavingField(null);
    if (error) {
      showToast(ar ? 'تعذر حفظ الاسم حالياً' : 'Unable to save your name right now');
      return;
    }

    updateLocalUser({ name: clean });
    setEditingField(null);
    showToast(ar ? 'تم حفظ الاسم' : 'Name saved');
  };

  const handleSavePhone = async () => {
    const normalized = normalizeProfilePhone(phoneInput);
    if (normalized === null && phoneInput.trim() !== '') {
      showToast(ar ? 'يرجى إدخال رقم هاتف صالح' : 'Please enter a valid phone number');
      return;
    }

    if (!normalized && user.phone) {
      showToast(
        ar
          ? 'لا يمكن حذف رقم الهاتف هنا. استخدم رقمًا بديلاً وأكمل التحقق.'
          : 'Phone numbers cannot be removed here. Verify a replacement number instead.',
      );
      return;
    }

    if ((normalized ?? '') === (user.phone ?? '')) {
      setEditingField(null);
      return;
    }
    if (!normalized) {
      showToast(ar ? 'يرجى إدخال رقم هاتف صالح' : 'Please enter a valid phone number');
      return;
    }

    setSavingField('phone');
    try {
      const result = await startTrustPhoneVerification({ phoneNumber: normalized });
      await refreshProfileSafely(refreshProfile);
      setEditingField(null);
      showToast(
        result.devCode
          ? (ar ? `رمز التحقق: ${result.devCode}` : `[DEV] Verification code: ${result.devCode}`)
          : (ar ? 'أرسلنا رمز التحقق. أكمل التأكيد من مركز الثقة.' : 'Verification code sent. Finish confirmation in Trust Center.'),
      );
      if (!result.devCode) { nav('/app/trust'); }
    } catch (error) {
      showToast(error instanceof Error ? error.message : (ar ? 'تعذر بدء التحقق من الهاتف' : 'Unable to start phone verification'));
    } finally {
      setSavingField(null);
    }
  };

  const handleExportData = () => {
    const data = JSON.stringify(buildProfileExportPayload(user), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'wasel-my-data.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast(ar ? 'تم تصدير بياناتك' : 'Data exported');
  };

  const handlePhotoSelection = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {return;}

    if (!file.type.startsWith('image/')) {
      showToast(ar ? 'يرجى اختيار صورة صالحة' : 'Please choose a valid image');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      showToast(ar ? 'الحد الأقصى للصورة 2MB' : 'Please choose an image smaller than 2MB');
      return;
    }

    try {
      const avatarUrl = await readAvatarFile(file);
      setSavingField('photo');
      const { error } = await updateProfile({ avatar_url: avatarUrl });
      setSavingField(null);
      if (error) {
        showToast(ar ? 'تعذر تحديث الصورة حالياً' : 'Unable to update your photo right now');
        return;
      }

      updateLocalUser({ avatar: avatarUrl });
      showToast(ar ? 'تم تحديث الصورة الشخصية' : 'Profile photo updated');
    } catch {
      showToast(ar ? 'تعذر تجهيز الصورة' : 'Unable to process that image');
    } finally {
      event.target.value = '';
    }
  };

  const handleNotificationSetup = async () => {
    if (!notificationSupport.isSupported) {
      showToast(ar ? 'الإشعارات غير مدعومة على هذا الجهاز' : 'Notifications are not supported on this device');
      return;
    }

    if (notificationSupport.permission === 'granted') {
      nav('/app/notifications');
      return;
    }

    const nextPermission = await notificationSupport.requestPermission();
    if (nextPermission === 'granted') {
      showToast(ar ? 'تم تفعيل تنبيهات واصل' : 'Wasel alerts are now enabled');
      nav('/app/notifications');
      return;
    }

    showToast(ar ? 'يمكنك تفعيل الإشعارات لاحقاً من إعدادات المتصفح' : 'You can enable notifications later from your browser settings');
  };

  const handleSignOut = async () => {
    await signOut();
    nav('/');
  };

  const handleDeletionContinue = async () => {
    const ticket = await createSupportTicket(user.id, {
      topic: 'cancellation',
      subject: 'Account deletion request',
      detail:
        'User requested account deletion from the profile danger zone and was signed out while support reviews the request.',
      relatedId: user.id,
      routeLabel: 'Profile deletion request',
      priority: 'high',
    });
    showToast(
      ar
        ? `تم تسجيل طلب الحذف عبر التذكرة ${ticket.id}. سيتم تسجيل الخروج الآن.`
        : `Deletion request logged as support ticket ${ticket.id}. Signing you out now.`,
    );
    await handleSignOut();
  };

  const profileChecks = [
    Boolean(user.name?.trim()),
    Boolean(user.email?.trim()),
    Boolean(user.phone?.trim()),
    user.emailVerified,
    user.phoneVerified,
  ];

  const profileCompleteness = Math.round(
    (profileChecks.filter(Boolean).length / profileChecks.length) * 100,
  );

  return {
    editingField,
    handleDeletionContinue,
    handleExportData,
    handleNotificationSetup,
    handlePhotoSelection,
    handleSaveName,
    handleSavePhone,
    handleSignOut,
    joinedText: getJoinedText(user.joinedAt, ar),
    nameInput,
    permissionStatus: getPermissionStatus(notificationSupport, ar),
    phoneInput,
    profileCompleteness,
    quickActions: buildQuickActions(ar, nav, handleNotificationSetup),
    roleLabel: getRoleLabel(user.role, ar),
    savingField,
    setEditingField,
    setNameInput,
    setPhoneInput,
    setShowDeleteConfirm,
    showDeleteConfirm,
    trustTier: getTrustTier(user.trustScore, ar),
    verificationItems: buildVerificationItems(user, ar),
    walletStatus: getWalletStatus(user, ar),
  };
}

