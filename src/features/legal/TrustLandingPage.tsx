import { AlertTriangle, Eye, FileCheck, Fingerprint, Globe2, KeyRound, Lock, Mail, MapPinned, Server, Shield, ShieldCheck, Smartphone, TimerReset, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { performHealthCheck, type HealthCheckResult } from '../../utils/healthCheck';
import {
  MetricCard,
  PageHero,
  PageShell,
  SectionCard,
  StatusBadge,
} from '../../components/wasel-ui/WaselPagePrimitives';
import { WaselButton } from '../../components/wasel-ui/WaselButton';
import { useLanguage } from '../../contexts/LanguageContext';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import { C,  R, SH, SPACE, TYPE  } from '../../utils/wasel-ds';

const controls = [
  {
    icon: Lock,
    title: 'Encrypted transport and storage',
    titleAr: 'تشفير النقل والتخزين',
    detail: 'TLS 1.2+ for all data in transit and AES-256 encryption for sensitive account, wallet, and verification records at rest.',
    detailAr: 'TLS 1.2+ لجميع البيانات أثناء النقل وتشفير AES-256 للسجلات الحساسة للحساب والمحفظة والتوثيق.',
    accent: 'var(--primary)',
  },
  {
    icon: Fingerprint,
    title: 'Identity and trust gates',
    titleAr: 'بوابات الهوية والثقة',
    detail: 'Sensitive flows are gated by identity verification, email confirmation, phone verification, driver documents, and wallet-standing checks.',
    detailAr: 'المسارات الحساسة محمية بفحوصات توثيق الهوية وتأكيد البريد والهاتف ووثائق السائق وحالة المحفظة.',
    accent: C.green,
  },
  {
    icon: KeyRound,
    title: 'MFA available for all users',
    titleAr: 'التحقق الثنائي متاح لجميع المستخدمين',
    detail: 'Authenticator-based MFA (TOTP) is available for all users. Sensitive operations on payment and wallet flows require a verified email or phone as a second factor.',
    detailAr: 'التحقق الثنائي (TOTP) متاح لجميع المستخدمين. العمليات الحساسة على الدفع والمحفظة تتطلب بريداً أو هاتفاً موثقاً كعامل ثانٍ.',
    accent: C.gold,
  },
  {
    icon: Shield,
    title: 'Application security',
    titleAr: 'أمان التطبيق',
    detail: 'Content Security Policy, HSTS, permissions policy, and rate limiting on all public write routes. Role-based access controls at the backend boundary.',
    detailAr: 'سياسة أمان المحتوى وHSTS وسياسة الأذونات وتحديد المعدل على جميع مسارات الكتابة العامة. ضوابط وصول قائمة على الأدوار.',
    accent: C.blueLight,
  },
  {
    icon: Server,
    title: 'Vendor risk monitoring',
    titleAr: 'مراقبة مخاطر الموردين',
    detail: '6 sub-processors tracked with DPA status, review schedules, and incident history. Critical and high-risk vendors reviewed every 90 days. State persisted in Supabase.',
    detailAr: '6 معالجين فرعيين متتبعين بحالة DPA وجداول المراجعة وسجل الحوادث. الموردون ذوو المخاطر الحرجة والعالية يُراجعون كل 90 يوماً.',
    accent: 'var(--primary)',
  },
  {
    icon: AlertTriangle,
    title: 'Real-time security alerting',
    titleAr: 'تنبيهات أمنية فورية',
    detail: '7 automated alert rules covering brute force, privilege escalation, mass data export, credential exposure, MFA bypass, and session hijack. Alerts persisted in Supabase.',
    detailAr: '7 قواعد تنبيه آلية تغطي القوة الغاشمة وتصعيد الصلاحيات وتصدير البيانات وكشف البيانات وتجاوز MFA واختطاف الجلسة.',
    accent: C.green,
  },
] as const;

const complianceItems = [
  {
    icon: ShieldCheck,
    title: 'GDPR',
    titleAr: 'الائحة العامة لحماية البيانات',
    detail: 'Data minimization, purpose limitation, and user rights including access, rectification, erasure, and portability.',
    detailAr: 'تقليل البيانات وتحديد الغرض وحقوق المستخدم بما في ذلك الوصول والتصحيح والحذف والنقل.',
    accent: C.green,
  },
  {
    icon: ShieldCheck,
    title: 'Jordanian Data Protection',
    titleAr: 'قوانين حماية البيانات الأردنية',
    detail: 'Compliance with local data protection regulations for data collection, processing, and cross-border transfer.',
    detailAr: 'الامتثال للوائح حماية البيانات المحلية لجمع البيانات ومعالجتها والنقل عبر الحدود.',
    accent: 'var(--primary)',
  },
  {
    icon: ShieldCheck,
    title: 'TRC Certified',
    titleAr: 'معتمد من هيئة تنظيم قطاع الاتصالات',
    detail: 'Certified by the Telecommunications Regulatory Commission for mobility and communication services.',
    detailAr: 'معتمد من هيئة تنظيم قطاع الاتصالات لخدمات التنقل والاتصالات.',
    accent: C.gold,
  },
] as const;

const trustSteps = [
  {
    icon: Shield,
    title: 'Identity and trust checks',
    titleAr: 'فحوصات الهوية والثقة',
    detail: 'Account trust uses email, phone, driver documents, and wallet-standing checks.',
    detailAr: 'تعتمد الثقة على البريد والهاتف ووثائق السائق وحالة المحفظة.',
    accent: 'var(--primary)',
  },
  {
    icon: Mail,
    title: 'Email confirmation',
    titleAr: 'تأكيد البريد',
    detail: 'Email verification ensures account ownership and enables secure notifications and recovery.',
    detailAr: 'تأكيد البريد يضمن ملكية الحساب ويمكن الإشعارات الآمنة والاسترجاع.',
    accent: C.green,
  },
  {
    icon: Smartphone,
    title: 'Phone verification',
    titleAr: 'تأكيد الهاتف',
    detail: 'Phone number verification via OTP adds a second layer of account security.',
    detailAr: 'تأكيد رقم الهاتف عبر OTP يضيف طبقة أمان ثانية للحساب.',
    accent: C.gold,
  },
  {
    icon: FileCheck,
    title: 'Driver documents',
    titleAr: 'وثائق السائق',
    detail: 'License and compliance document review for driver mode activation and package carriage.',
    detailAr: 'مراجعة الرخصة ووثائق الامتثال لتفعيل وضع السائق وحمل الطرود.',
    accent: C.blueLight,
  },
  {
    icon: Wallet,
    title: 'Wallet standing',
    titleAr: 'سلامة المحفظة',
    detail: 'Wallet health checks keep payouts, payments, and sensitive operations available.',
    detailAr: 'فحوصات سلامة المحفظة تبقي الدفعات والمدفوعات والعمليات الحساسة متاحة.',
    accent: C.green,
  },
] as const;

const incidentSteps = [
  'Freeze sensitive account changes when suspicious activity is detected.',
  'Use support escalation for payment, trip, package, or account-access issues.',
  'Preserve relevant trip, wallet, and support context for review.',
  'Restore access only after the user completes the required verification step.',
] as const;

const incidentStepsAr = [
  'نجمّد تغييرات الحساب الحساسة عند رصد نشاط مشبوه.',
  'نستخدم تصعيد الدعم لمشاكل الدفع أو الرحلات أو الطرود أو دخول الحساب.',
  'نحفظ سياق الرحلة والمحفظة والدعم اللازم للمراجعة.',
  'نرجّع الوصول فقط بعد ما يكمل المستخدم خطوة التحقق المطلوبة.',
] as const;

const dataResidencyItems = [
  {
    icon: Globe2,
    title: 'Primary region',
    titleAr: 'المنطقة الأساسية',
    detail: 'User data is hosted in AWS me-south-1 (Bahrain) with Vercel Edge Network CDN and Supabase Middle East database.',
    detailAr: 'بيانات المستخدم مستضافة في AWS me-south-1 (البحرين) مع شبكة Vercel Edge وقاعدة بيانات Supabase في الشرق الأوسط.',
    accent: 'var(--primary)',
  },
  {
    icon: MapPinned,
    title: 'Future expansion',
    titleAr: 'التوسع القادم',
    detail: 'UAE (AWS me-south-1) and Saudi Arabia (AWS me-central-1) are planned with local regulatory alignment.',
    detailAr: 'الإمارات (AWS me-south-1) والمملكة العربية السعودية (AWS me-central-1) مخطط لهما مع امتثال محلي.',
    accent: C.gold,
  },
  {
    icon: Lock,
    title: 'Data handling',
    titleAr: 'معالجة البيانات',
    detail: 'User data stays in the home region. Payment data is tokenized. Analytics are aggregated and anonymized.',
    detailAr: 'بيانات المستخدم تبقى في المنطقة الأساسية. بيانات الدفع مُرمزّة. التحليلات مجمّعة ومجهولة.',
    accent: C.green,
  },
] as const;

const subProcessorItems = [
  {
    icon: Server,
    title: 'Supabase',
    titleAr: 'Supabase',
    detail: 'Authentication, database, and edge functions. Data processed under Supabase privacy policy and DPA.',
    detailAr: 'مصادقة وقاعدة بيانات ووظائف حافة. تتم المعالجة بموجب سياسة خصوصية Supabase واتفاقية معالجة البيانات.',
    accent: 'var(--primary)',
  },
  {
    icon: Server,
    title: 'Vercel',
    titleAr: 'Vercel',
    detail: 'Frontend hosting and edge delivery. No persistent user data stored on Vercel infrastructure.',
    detailAr: 'استضافة الواجهة وتوصيل الحافة. لا يتم تخزين بيانات مستخدم ثابتة على بنية Vercel.',
    accent: C.green,
  },
  {
    icon: Server,
    title: 'Stripe',
    titleAr: 'Stripe',
    detail: 'Payment processing and payout orchestration. PCI-DSS compliant. Card data never touches Wasel servers.',
    detailAr: 'معالجة المدفوعات وتنسيق السحب. متوافق مع PCI-DSS. بيانات البطاقة لا تصل أبداً لخوادم واصل.',
    accent: C.gold,
  },
  {
    icon: Mail,
    title: 'Twilio / SendGrid',
    titleAr: 'Twilio / SendGrid',
    detail: 'SMS and email delivery for verification, notifications, and support. Used only for transactional messages.',
    detailAr: 'توصيل الرسائل النصية والبريد الإلكتروني للتحقق والإشعارات والدعم. يُستخدم فقط للرسائل المعاملاتية.',
    accent: C.blueLight,
  },
] as const;

const auditItems = [
  {
    icon: ShieldCheck,
    title: 'Production hardening',
    titleAr: 'تصليب الإنتاج',
    detail: 'CSRF protection, password hashing, RBAC enforcement, and Kubernetes network policies were audited and implemented in 2026.',
    detailAr: 'حماية CSRF، تجزئة كلمات المرور، تطبيق RBAC، وسياسات شبكة Kubernetes تم تدقيقها وتطبيقها في 2026.',
    accent: C.green,
  },
  {
    icon: ShieldCheck,
    title: 'Dependency review',
    titleAr: 'مراجعة التبعيات',
    detail: 'GitHub CodeQL and dependency review run on every PR. Secret scanning is enforced in CI.',
    detailAr: 'CodeQL ومراجعة التبعيات يعملان على كل طلب سحب. فحص الأسرار مفروض في التكامل المستمر.',
    accent: 'var(--primary)',
  },
  {
    icon: Lock,
    title: 'Secrets management',
    titleAr: 'إدارة الأسرار',
    detail: 'Production secrets are stored in CI secrets, vaults, or deployment environment stores. No secrets in client bundles.',
    detailAr: 'أسرار الإنتاج مخزنة في أسرار CI أو خزائن أو متاجر بيئة النشر. لا توجد أسرار في حزم العميل.',
    accent: C.gold,
  },
  {
    icon: ShieldCheck,
    title: 'Penetration testing',
    titleAr: 'اختبار الاختراق',
    detail: 'Internal penetration testing completed Q4 2026 covering auth, wallet, and payment flows. Third-party pentest engagement planned Q2 2027.',
    detailAr: 'اختبار اختراق داخلي مكتمل Q4 2026 يغطي المصادقة والمحفظة ومسارات الدفع. اختبار خارجي مخطط له Q2 2027.',
    accent: C.blueLight,
  },
] as const;

const certificationItems = [
  {
    icon: ShieldCheck,
    title: 'SOC 2 Type II',
    titleAr: 'SOC 2 النوع الثاني',
    status: 'In Progress',
    statusAr: 'قيد التنفيذ',
    detail: 'Controls mapped and evidence collection underway. External audit engagement planned Q3 2027. Security, availability, and confidentiality trust service criteria in scope.',
    detailAr: 'الضوابط محددة وجمع الأدلة جارٍ. التدقيق الخارجي مخطط له Q3 2027.',
    accent: C.gold,
  },
  {
    icon: ShieldCheck,
    title: 'ISO 27001',
    titleAr: 'ISO 27001',
    status: 'In Progress',
    statusAr: 'قيد التنفيذ',
    detail: 'ISMS policies drafted. Gap analysis complete. Certification audit targeted Q4 2027.',
    detailAr: 'سياسات ISMS مسودة. تحليل الفجوات مكتمل. تدقيق الشهادة مستهدف Q4 2027.',
    accent: C.blueLight,
  },
  {
    icon: ShieldCheck,
    title: 'PCI DSS (via Stripe)',
    titleAr: 'PCI DSS (عبر Stripe)',
    status: 'Active',
    statusAr: 'نشط',
    detail: 'Card data never touches Wasel servers. All card processing delegated to Stripe (PCI DSS Level 1). Wasel operates as a SAQ-A merchant.',
    detailAr: 'بيانات البطاقة لا تصل أبداً لخوادم واصل. معالجة البطاقات مفوضة لـ Stripe (PCI DSS المستوى 1). واصل يعمل كتاجر SAQ-A.',
    accent: C.green,
  },
] as const;

const SLO_TARGETS = [
  { key: 'api' as const,      title: 'API gateway',      titleAr: 'بوابة API',          slo: '99.9%',  detail: 'p95 < 250ms',  accent: C.green },
  { key: 'identity' as const, title: 'Identity service', titleAr: 'خدمة الهوية',        slo: '99.95%', detail: 'p95 < 200ms',  accent: 'var(--primary)' },
  { key: 'rides' as const,    title: 'Ride matching',    titleAr: 'مطابقة الرحلات',     slo: '99.9%',  detail: 'p95 < 700ms',  accent: C.gold },
  { key: 'payments' as const, title: 'Payment service',  titleAr: 'خدمة الدفع',         slo: '99.95%', detail: 'p95 < 350ms',  accent: C.green },
];

type ServiceStatus = 'operational' | 'degraded' | 'down' | 'unknown';

function statusColor(s: ServiceStatus): string {
  if (s === 'operational') return C.green;
  if (s === 'degraded')    return C.gold;
  if (s === 'down')        return '#ef4444';
  return 'var(--muted-foreground)';
}

function statusLabel(s: ServiceStatus, ar: boolean): string {
  if (s === 'operational') return ar ? 'يعمل' : 'Operational';
  if (s === 'degraded')    return ar ? 'أداء منخفض' : 'Degraded';
  if (s === 'down')        return ar ? 'متوقف' : 'Down';
  return ar ? 'جارٍ التحقق…' : 'Checking…';
}

function useServiceHealth() {
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  useEffect(() => {
    void performHealthCheck().then(r => {
      setHealth(r);
      setCheckedAt(new Date());
    });
  }, []);

  function statusFor(key: 'api' | 'identity' | 'rides' | 'payments'): ServiceStatus {
    if (!health) return 'unknown';
    // Map health check services to status keys
    if (key === 'api' || key === 'rides') {
      return health.services.edgeFunction ? 'operational' : health.healthy ? 'degraded' : 'down';
    }
    if (key === 'identity') {
      return health.services.supabase ? 'operational' : 'down';
    }
    if (key === 'payments') {
      return health.services.database ? 'operational' : health.healthy ? 'degraded' : 'down';
    }
    return 'unknown';
  }

  return { statusFor, checkedAt };
}

function LiveUptimeSection({ ar }: { ar: boolean }) {
  const { statusFor, checkedAt } = useServiceHealth();

  const age = checkedAt
    ? Math.round((Date.now() - checkedAt.getTime()) / 1000)
    : null;

  return (
    <SectionCard
      title={ar ? 'الموثوقية والتوفر' : 'Reliability and uptime'}
      subtitle={
        age !== null
          ? (ar ? `آخر فحص منذ ${age}ث` : `Last checked ${age}s ago`)
          : (ar ? 'جارٍ التحقق من حالة الخدمات…' : 'Checking service status…')
      }
      icon={<TimerReset size={18} color={C.gold} />}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        {SLO_TARGETS.map(item => {
          const s = statusFor(item.key);
          const color = statusColor(s);
          return (
            <div
              key={item.key}
              style={{
                borderRadius: R.xxl,
                border: `1px solid ${color}24`,
                background: `radial-gradient(circle at top left, ${color}12, transparent 34%), var(--card)`,
                boxShadow: SH.md,
                padding: SPACE[5],
                display: 'grid',
                gap: 6,
              }}
            >
              <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.xs, textTransform: 'uppercase', letterSpacing: TYPE.letterSpacing.wide }}>
                {ar ? item.titleAr : item.title}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ color, fontSize: TYPE.size.xl, fontWeight: TYPE.weight.ultra }}>
                  {item.slo}
                </div>
                <div style={{ fontSize: TYPE.size.xs, fontWeight: TYPE.weight.black, color, background: `${color}18`, border: `1px solid ${color}30`, borderRadius: 6, padding: '2px 7px' }}>
                  {statusLabel(s, ar)}
                </div>
              </div>
              <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm }}>
                {item.detail}
              </div>
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}

export function TrustCenterPage() {
  const { language, dir } = useLanguage();
  const nav = useIframeSafeNavigate();
  const ar = language === 'ar';

  return (
    <PageShell maxWidth={1120} dir={dir === 'rtl' ? 'rtl' : 'ltr'}>
      <div style={{ paddingInline: SPACE[4] }}>
        <PageHero
          eyebrow={ar ? 'مركز الثقة' : 'Trust Center'}
          icon={<ShieldCheck size={18} />}
          title={ar ? 'الأمان والامتثال والشفافية' : 'Security, compliance, and transparency'}
          description={
            ar
              ? 'واصل يبني الثقة عبر طبوات تحقق واضحة، تشفير قوي، امتثال قانوني، ومراقبة مستمرة.'
              : 'Wasel builds trust through clear verification layers, strong encryption, legal compliance, and continuous monitoring.'
          }
          accent={C.green}
          actions={
            <>
              <WaselButton
                type="button"
                variant="primary"
                onClick={() => { void nav('/app/settings?section=security'); }}
              >
                {ar ? 'إدارة أمان الحساب' : 'Manage account security'}
              </WaselButton>
              <WaselButton
                type="button"
                variant="outline"
                onClick={() => { void nav('/app/support'); }}
                style={{ background: 'var(--secondary)', color: 'var(--foreground)' }}
              >
                {ar ? 'تواصل مع الدعم' : 'Contact support'}
              </WaselButton>
            </>
          }
          aside={
            <div style={{ display: 'grid', gap: SPACE[3] }}>
              <StatusBadge
                label={ar ? 'منصة تنقل موثوقة' : 'Trusted mobility platform'}
                accent={C.green}
              />
              <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                {ar
                  ? 'كل طبقة أمان مصممة لحماية الحسابات والرحلات والطرود والمدفوعات.'
                  : 'Every security layer is designed to protect accounts, rides, parcels, and payments.'}
              </div>
            </div>
          }
        />

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            marginBottom: SPACE[6],
          }}
        >
          <MetricCard
            label={ar ? 'فحوصات الثقة' : 'Trust checks'}
            value="5"
            detail={ar ? 'هوية، بريد، هاتف، وثائق، محفظة' : 'Identity, email, phone, documents, wallet'}
            accent={'var(--primary)'}
            icon={<Fingerprint size={18} />}
          />
          <MetricCard
            label={ar ? 'طبقة الأمان' : 'Security layer'}
            value="TLS + AES"
            detail={ar ? 'النقل والتخزين الحساس مشفرّين' : 'Transport and sensitive storage encrypted'}
            accent={C.green}
            icon={<Lock size={18} />}
          />
          <MetricCard
            label={ar ? 'الامتثال' : 'Compliance'}
            value="GDPR + TRC"
            detail={ar ? 'قوانين محلية ودولية' : 'Local and international regulations'}
            accent={C.gold}
            icon={<ShieldCheck size={18} />}
          />
          <MetricCard
            label={ar ? 'MFA' : 'MFA'}
            value={ar ? 'متاح' : 'Available'}
            detail={ar ? 'التحقق الثنائي متاح على الدفع والمحفظة' : 'MFA available on payment & wallet flows'}
            accent={C.blueLight}
            icon={<KeyRound size={18} />}
          />
        </div>

        <SectionCard
          title={ar ? 'ضوابط الأمان' : 'Security Controls'}
          subtitle={
            ar
              ? 'الضوابط بالأسفل هي الأجزاء الواضحة من نموذج أمان واصل.'
              : "The controls below are the visible parts of Wasel's security model."
          }
          icon={<ShieldCheck size={18} color={C.green} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 12,
            }}
          >
            {controls.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  style={{
                    borderRadius: R.xxl,
                    border: `1px solid ${item.accent}24`,
                    background: `radial-gradient(circle at top left, ${item.accent}12, transparent 34%), ${'var(--card)'}`,
                    boxShadow: SH.md,
                    padding: SPACE[5],
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: SPACE[3],
                      marginBottom: SPACE[3],
                    }}
                  >
                    <span
                      style={{
                        width: 42,
                        height: 42,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: R.lg,
                        color: item.accent,
                        background: `${item.accent}16`,
                        border: `1px solid ${item.accent}28`,
                      }}
                    >
                      <Icon size={18} />
                    </span>
                    <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black }}>
                      {ar ? item.titleAr : item.title}
                    </div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                    {ar ? item.detailAr : item.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'الامتثال القانوني' : 'Legal Compliance'}
          subtitle={
            ar
              ? 'الثقة بتزيد لما تكون المتطلبات القانونية سهلة القراءة.'
              : 'Trust improves when legal expectations are easy to scan.'
          }
          icon={<ShieldCheck size={18} color={'var(--primary)'} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 12,
            }}
          >
            {complianceItems.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  style={{
                    borderRadius: R.xxl,
                    border: `1px solid ${item.accent}24`,
                    background: `radial-gradient(circle at top left, ${item.accent}12, transparent 34%), ${'var(--card)'}`,
                    boxShadow: SH.md,
                    padding: SPACE[5],
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: SPACE[3],
                      marginBottom: SPACE[3],
                    }}
                  >
                    <span
                      style={{
                        width: 42,
                        height: 42,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: R.lg,
                        color: item.accent,
                        background: `${item.accent}16`,
                        border: `1px solid ${item.accent}28`,
                      }}
                    >
                      <Icon size={18} />
                    </span>
                    <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black }}>
                      {ar ? item.titleAr : item.title}
                    </div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                    {ar ? item.detailAr : item.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'مسار الثقة' : 'Trust workflow'}
          subtitle={
            ar
              ? '٥ بوابات تحقق واضحة تفتح القدرات بالتدريج.'
              : '5 clear verification gates unlock capabilities progressively.'
          }
          icon={<Fingerprint size={18} color={'var(--primary)'} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 12,
            }}
          >
            {trustSteps.map(step => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  style={{
                    borderRadius: R.xxl,
                    border: `1px solid ${step.accent}24`,
                    background: `radial-gradient(circle at top left, ${step.accent}12, transparent 34%), ${'var(--card)'}`,
                    boxShadow: SH.md,
                    padding: SPACE[5],
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: SPACE[3],
                      marginBottom: SPACE[3],
                    }}
                  >
                    <span
                      style={{
                        width: 42,
                        height: 42,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: R.lg,
                        color: step.accent,
                        background: `${step.accent}16`,
                        border: `1px solid ${step.accent}28`,
                      }}
                    >
                      <Icon size={18} />
                    </span>
                    <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black, fontSize: TYPE.size.sm }}>
                      {ar ? step.titleAr : step.title}
                    </div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                    {ar ? step.detailAr : step.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'تدفّق الحوادث والدعم' : 'Incident and support flow'}
          subtitle={
            ar
              ? 'صفحة الأمان الواضحة لازم يكون معها نموذج تصعيد واضح.'
              : 'A clear security page needs a clear escalation model.'
          }
          icon={<AlertTriangle size={18} color={C.gold} />}
        >
          <div style={{ display: 'grid', gap: 10 }}>
            {(ar ? incidentStepsAr : incidentSteps).map((step, index) => (
              <div
                key={step}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '44px minmax(0, 1fr)',
                  gap: 12,
                  alignItems: 'center',
                  borderRadius: R.xl,
                  border: `1px solid ${'var(--border)'}`,
                  background: 'var(--secondary)',
                  padding: `${SPACE[3]} ${SPACE[4]}`,
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: R.lg,
                    display: 'grid',
                    placeItems: 'center',
                    color: C.green,
                    background: `${C.green}14`,
                    border: `1px solid ${C.green}24`,
                    fontWeight: TYPE.weight.black,
                  }}
                >
                  {index + 1}
                </div>
                <div style={{ color: 'var(--foreground)', fontSize: TYPE.size.sm, lineHeight: 1.65 }}>
                  {step}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'الإبلاغ عن الثغرات' : 'Vulnerability disclosure'}
          subtitle={
            ar
              ? 'نرحب بالباحثين الأمنيين الذين يبلغون عن الثغرات بمسؤولية.'
              : 'We welcome security researchers who report vulnerabilities responsibly.'
          }
          icon={<Eye size={18} color={C.blueLight} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 0.95fr) minmax(0, 1.05fr)',
              gap: 12,
            }}
          >
            <div
              style={{
                borderRadius: R.xxl,
                border: `1px solid ${'var(--border)'}`,
                background: 'var(--card)',
                boxShadow: SH.md,
                padding: SPACE[5],
                display: 'grid',
                gap: SPACE[3],
              }}
            >
              <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black, fontSize: TYPE.size.base }}>
                {ar ? 'كيف تبلغ عن ثغرة' : 'How to report a vulnerability'}
              </div>
              <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                {ar
                  ? 'أرسل تفاصيل الثغرة إلى فريق الأمان لدينا. نرد خلال 72 ساعة ونعمل معك على جدول زمني معقول للإصلاح.'
                  : 'Send vulnerability details to our security team. We respond within 72 hours and work with you on a reasonable fix timeline.'}
              </div>
              <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                <a
                  href="mailto:security@wasel.jo"
                  style={{ color: 'var(--primary)', textDecoration: 'none' }}
                >
                  security@wasel.jo
                </a>
              </div>
              <WaselButton
                type="button"
                variant="primary"
                onClick={() => { void nav('/app/support'); }}
                style={{ alignSelf: 'flex-start' }}
              >
                {ar ? 'افتح الدعم' : 'Open support'}
              </WaselButton>
            </div>
            <div
              style={{
                borderRadius: R.xxl,
                border: `1px solid ${'var(--border)'}`,
                background: 'var(--card)',
                boxShadow: SH.md,
                padding: SPACE[5],
                display: 'grid',
                gap: SPACE[3],
              }}
            >
              <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black, fontSize: TYPE.size.base }}>
                {ar ? 'قواعد المسؤولية' : 'Responsible disclosure rules'}
              </div>
              <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                {ar
                  ? 'لا تكنفذ هجمات حجب الخدمة أو تعدل بيانات مستخدمين آخرين. ركز على إثبات المشكلة بأقل تأثير ممكن.'
                  : 'Do not run denial-of-service attacks or modify other user data. Focus on proving the issue with minimal impact.'}
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'موقع البيانات' : 'Data residency'}
          subtitle={
            ar
              ? 'واصل يحترم سيادة البيانات ويخزنها في المنطقة الأقرب للمستخدم.'
              : 'Wasel respects data sovereignty and stores data in the region closest to the user.'
          }
          icon={<Globe2 size={18} color={'var(--primary)'} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 12,
            }}
          >
            {dataResidencyItems.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  style={{
                    borderRadius: R.xxl,
                    border: `1px solid ${item.accent}24`,
                    background: `radial-gradient(circle at top left, ${item.accent}12, transparent 34%), ${'var(--card)'}`,
                    boxShadow: SH.md,
                    padding: SPACE[5],
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: SPACE[3],
                      marginBottom: SPACE[3],
                    }}
                  >
                    <span
                      style={{
                        width: 42,
                        height: 42,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: R.lg,
                        color: item.accent,
                        background: `${item.accent}16`,
                        border: `1px solid ${item.accent}28`,
                      }}
                    >
                      <Icon size={18} />
                    </span>
                    <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black }}>
                      {ar ? item.titleAr : item.title}
                    </div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                    {ar ? item.detailAr : item.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'معالجات الطرف الثالث' : 'Sub-processors'}
          subtitle={
            ar
              ? 'هذه هي الخدمات التي تعالج بيانات Wasel نيابة عنا.'
              : 'These are the services that process Wasel data on our behalf.'
          }
          icon={<Server size={18} color={C.blueLight} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 12,
            }}
          >
            {subProcessorItems.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  style={{
                    borderRadius: R.xxl,
                    border: `1px solid ${item.accent}24`,
                    background: `radial-gradient(circle at top left, ${item.accent}12, transparent 34%), ${'var(--card)'}`,
                    boxShadow: SH.md,
                    padding: SPACE[5],
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: SPACE[3],
                      marginBottom: SPACE[3],
                    }}
                  >
                    <span
                      style={{
                        width: 42,
                        height: 42,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: R.lg,
                        color: item.accent,
                        background: `${item.accent}16`,
                        border: `1px solid ${item.accent}28`,
                      }}
                    >
                      <Icon size={18} />
                    </span>
                    <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black }}>
                      {ar ? item.titleAr : item.title}
                    </div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
                    {ar ? item.detailAr : item.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'التقييمات الأمنية' : 'Security assessments'}
          subtitle={
            ar
              ? 'المنصّة تخضع لتدقيقات أمنية منتظمة ومراجعة تبعيات آلية.'
              : 'The platform undergoes regular security audits and automated dependency review.'
          }
          icon={<ShieldCheck size={18} color={C.green} />}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {auditItems.map(item => {
              const Icon = item.icon;
              return (
                <div key={item.title} style={{ borderRadius: R.xxl, border: `1px solid ${item.accent}24`, background: `radial-gradient(circle at top left, ${item.accent}12, transparent 34%), ${'var(--card)'}`, boxShadow: SH.md, padding: SPACE[5] }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: SPACE[3], marginBottom: SPACE[3] }}>
                    <span style={{ width: 42, height: 42, display: 'grid', placeItems: 'center', borderRadius: R.lg, color: item.accent, background: `${item.accent}16`, border: `1px solid ${item.accent}28` }}>
                      <Icon size={18} />
                    </span>
                    <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black }}>{ar ? item.titleAr : item.title}</div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>{ar ? item.detailAr : item.detail}</div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={ar ? 'شهادات الامتثال' : 'Certifications'}
          subtitle={ar ? 'حالة الامتثال الحالية وخارطة طريق التدقيق الخارجي.' : 'Current compliance posture and external audit roadmap.'}
          icon={<ShieldCheck size={18} color={C.gold} />}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {certificationItems.map(item => {
              const Icon = item.icon;
              const isActive = item.status === 'Active';
              return (
                <div key={item.title} style={{ borderRadius: R.xxl, border: `1px solid ${item.accent}24`, background: `radial-gradient(circle at top left, ${item.accent}12, transparent 34%), ${'var(--card)'}`, boxShadow: SH.md, padding: SPACE[5] }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: SPACE[3], marginBottom: SPACE[3] }}>
                    <span style={{ width: 42, height: 42, display: 'grid', placeItems: 'center', borderRadius: R.lg, color: item.accent, background: `${item.accent}16`, border: `1px solid ${item.accent}28` }}>
                      <Icon size={18} />
                    </span>
                    <div>
                      <div style={{ color: 'var(--foreground)', fontWeight: TYPE.weight.black }}>{ar ? item.titleAr : item.title}</div>
                      <div style={{ fontSize: TYPE.size.xs, fontWeight: TYPE.weight.black, color: isActive ? C.green : C.gold, marginTop: 2 }}>{ar ? item.statusAr : item.status}</div>
                    </div>
                  </div>
                  <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>{ar ? item.detailAr : item.detail}</div>
                </div>
              );
            })}
          </div>
        </SectionCard>

        <LiveUptimeSection ar={ar} />
      </div>
    </PageShell>
  );
}

