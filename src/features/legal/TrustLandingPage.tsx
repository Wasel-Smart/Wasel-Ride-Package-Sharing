import { AlertTriangle, Eye, FileCheck, Fingerprint, Globe2, KeyRound, Lock, Mail, MapPinned, Server, Shield, ShieldCheck, Smartphone, TimerReset, Wallet } from 'lucide-react';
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
    detail: 'Data in transit and at rest is protected by the configured hosting and database controls. This page does not publish a verified algorithm or deployment-specific control statement.',
    detailAr: 'تحمي ضوابط الاستضافة وقاعدة البيانات البيانات أثناء النقل والتخزين. لا تنشر هذه الصفحة خوارزمية مؤكدة أو تفاصيل ضوابط خاصة بالنشر الحالي.',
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
    title: 'Two-factor protection',
    titleAr: 'حماية التحقق الثنائي',
    detail: 'Authenticator-based two-factor setup depends on support in the current account environment. Check Security settings for availability.',
    detailAr: 'يعتمد إعداد التحقق الثنائي عبر تطبيق المصادقة على دعم بيئة الحساب الحالية. راجع إعدادات الأمان لمعرفة مدى التوفر.',
    accent: C.gold,
  },
  {
    icon: Shield,
    title: 'Application security',
    titleAr: 'أمان التطبيق',
    detail: 'The application configures browser security headers, request protections, rate limits, and server-side authorization. Coverage depends on the route and deployment.',
    detailAr: 'يهيئ التطبيق ترويسات أمان المتصفح وحماية الطلبات وتحديد المعدل والتفويض على الخادم. تختلف التغطية حسب المسار وبيئة النشر.',
    accent: C.blueLight,
  },
] as const;

const complianceItems = [
  {
    icon: ShieldCheck,
    title: 'Privacy and data rights',
    titleAr: 'الائحة العامة لحماية البيانات',
    detail: 'Read the Privacy Policy for current data-handling disclosures and available account requests. This page is not a certification statement.',
    detailAr: 'راجع سياسة الخصوصية لمعرفة إفصاحات معالجة البيانات والطلبات المتاحة للحساب. لا تمثل هذه الصفحة شهادة امتثال.',
    accent: C.green,
  },
  {
    icon: ShieldCheck,
    title: 'Local regulatory disclosures',
    titleAr: 'قوانين حماية البيانات الأردنية',
    detail: 'Contact Wasel for current, jurisdiction-specific regulatory information and data-processing terms.',
    detailAr: 'تواصل مع واصل للحصول على معلومات تنظيمية وشروط معالجة بيانات محدثة ومحددة للولاية القضائية.',
    accent: 'var(--primary)',
  },
  {
    icon: ShieldCheck,
    title: 'Telecommunications licensing',
    titleAr: 'معتمد من هيئة تنظيم قطاع الاتصالات',
    detail: 'No TRC certification claim is made here. Contact Wasel for current license or authorization details.',
    detailAr: 'لا تدعي هذه الصفحة وجود شهادة من هيئة تنظيم قطاع الاتصالات. تواصل مع واصل للحصول على تفاصيل الترخيص أو التفويض الحالي.',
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
    title: 'Deployment region',
    titleAr: 'منطقة النشر',
    detail: 'The current deployment region and data location are not verified or published on this page. Contact Wasel for the current provider-region list.',
    detailAr: 'لم يتم التحقق من منطقة النشر وموقع البيانات الحاليين أو نشرهما في هذه الصفحة. تواصل مع واصل للحصول على قائمة المناطق الحالية لدى المزوّدين.',
    accent: 'var(--primary)',
  },
  {
    icon: MapPinned,
    title: 'Regional plans',
    titleAr: 'الخطط الإقليمية',
    detail: 'Regional expansion plans and regulatory readiness are not published here.',
    detailAr: 'لا تنشر هذه الصفحة خطط التوسع الإقليمي أو جاهزية الامتثال التنظيمي.',
    accent: C.gold,
  },
  {
    icon: Lock,
    title: 'Data handling',
    titleAr: 'معالجة البيانات',
    detail: 'Data transfers, retention, and payment-data handling are described in the Privacy Policy and provider terms; contact support for deployment-specific details.',
    detailAr: 'توضح سياسة الخصوصية وشروط المزوّدين نقل البيانات والاحتفاظ بها ومعالجة بيانات الدفع؛ تواصل مع الدعم للتفاصيل الخاصة بالنشر الحالي.',
    accent: C.green,
  },
] as const;

const subProcessorItems = [
  {
    icon: Server,
    title: 'Supabase',
    titleAr: 'Supabase',
    detail: 'May provide authentication, database, and serverless functions where configured. Processing location depends on the active project configuration.',
    detailAr: 'قد توفر المصادقة وقاعدة البيانات والوظائف دون خادم عند تهيئتها. يعتمد موقع المعالجة على إعداد المشروع النشط.',
    accent: 'var(--primary)',
  },
  {
    icon: Server,
    title: 'Vercel',
    titleAr: 'Vercel',
    detail: 'May provide frontend hosting and edge delivery. See the Privacy Policy for applicable provider disclosures and data handling.',
    detailAr: 'قد توفر استضافة الواجهة وتوصيل الحافة. راجع سياسة الخصوصية لإفصاحات المزوّدين ومعالجة البيانات المنطبقة.',
    accent: C.green,
  },
  {
    icon: Server,
    title: 'Stripe',
    titleAr: 'Stripe',
    detail: 'May process payment transactions where enabled. Review the Privacy Policy and payment-provider terms for the applicable data flow.',
    detailAr: 'قد تعالج معاملات الدفع عند تفعيلها. راجع سياسة الخصوصية وشروط مزوّد الدفع لمعرفة تدفق البيانات المنطبق.',
    accent: C.gold,
  },
  {
    icon: Mail,
    title: 'Twilio / SendGrid',
    titleAr: 'Twilio / SendGrid',
    detail: 'May deliver verification and transactional messages when configured. The active provider depends on the deployment.',
    detailAr: 'قد توصل رسائل التحقق والرسائل التشغيلية عند تهيئتها. يعتمد المزوّد النشط على بيئة النشر.',
    accent: C.blueLight,
  },
] as const;

const auditItems = [
  {
    icon: ShieldCheck,
    title: 'Production hardening',
    titleAr: 'تصليب الإنتاج',
    detail: 'The repository includes request-security controls, authorization checks, and CI security workflows. This page does not claim an independent audit.',
    detailAr: 'يتضمن المستودع ضوابط أمان للطلبات وفحوصات تفويض ومسارات أمان للتكامل المستمر. لا تدعي هذه الصفحة إجراء تدقيق مستقل.',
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
    detail: 'Secret scanning is configured in CI. Deployment secret storage and client-bundle exposure should be verified for each production environment.',
    detailAr: 'تم تهيئة فحص الأسرار في التكامل المستمر. يجب التحقق من تخزين أسرار النشر وعدم كشفها في حزم العميل لكل بيئة إنتاج.',
    accent: C.gold,
  },
] as const;

const statusDisclosure = {
  en: 'Wasel does not currently publish measured uptime or latency figures on this page. Contact support for current service availability or incident information.',
  ar: 'لا تنشر واصل حالياً أرقاماً مقاسة للتوفر أو زمن الاستجابة في هذه الصفحة. تواصل مع الدعم لمعرفة التوفر الحالي أو معلومات الحوادث.',
} as const;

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
            value={ar ? 'الإفصاحات' : 'Disclosures'}
            detail={ar ? 'راجع السياسات للحصول على المعلومات الحالية' : 'See policies for current information'}
            accent={C.gold}
            icon={<ShieldCheck size={18} />}
          />
          <MetricCard
            label={ar ? 'مسار المشكلة' : 'Issue path'}
            value={ar ? 'الدعم' : 'Support'}
            detail={ar ? 'تصعيد مرتبط بالرحلات والطرود' : 'Escalation tied to trips and packages'}
            accent={C.blueLight}
            icon={<AlertTriangle size={18} />}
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
          title={ar ? 'الخصوصية والمعلومات التنظيمية' : 'Privacy and regulatory information'}
          subtitle={
            ar
              ? 'راجع الإفصاحات المنشورة واطلب معلومات محدثة عن التراخيص والامتثال.'
              : 'Review published disclosures and request current licensing or compliance information.'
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
                  ? 'أرسل تفاصيل الثغرة إلى security@wasel.jo. لا نعلن حالياً عن مدة استجابة مضمونة.'
                  : 'Email security@wasel.jo with vulnerability details. We do not currently publish a guaranteed response time.'}
              </div>
              <a
                href="mailto:security@wasel.jo?subject=Security%20vulnerability%20report"
                style={{ alignSelf: 'flex-start', color: 'var(--primary)', fontWeight: TYPE.weight.bold }}
              >
                {ar ? 'راسل فريق الأمان' : 'Email the security team'}
              </a>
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
              ? 'لم يتم التحقق من مناطق النشر الحالية هنا. اطلب القائمة الحالية من فريق واصل.'
              : 'Current deployment regions are not verified on this page. Request the current list from Wasel.'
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
              ? 'تعرض هذه الصفحة ضوابط المستودع ومسارات التكامل المستمر، ولا تدعي تدقيقاً مستقلاً.'
              : 'This page describes repository controls and CI workflows; it does not claim an independent audit.'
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
            {auditItems.map(item => {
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
          title={ar ? 'الموثوقية والتوفر' : 'Reliability and uptime'}
          subtitle={
            ar
              ? 'لا ننشر حالياً أرقاماً مقاسة للتوفر أو زمن الاستجابة.'
              : 'Measured uptime and latency figures are not currently published.'
          }
          icon={<TimerReset size={18} color={C.gold} />}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 12,
            }}
          >
            <div style={{ color: 'var(--muted-foreground)', fontSize: TYPE.size.sm, lineHeight: 1.7 }}>
              {ar ? statusDisclosure.ar : statusDisclosure.en}
            </div>
          </div>
        </SectionCard>
      </div>
    </PageShell>
  );
}

