import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import {
  InfoCard,
  MetricTile,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { waselMobileConfig } from '../lib/config';
import type { RootStackParamList } from '../navigation/types';
import { paymentService, createTopUpSession } from '../services/payments';
import { mobileAuth } from '../services/auth';
import { useLanguage } from '../contexts/LanguageContext';
import { colors, radii, spacing } from '../theme';

type WalletTx = Awaited<ReturnType<typeof paymentService.getTransactions>>[number];
type WalletReward = Awaited<ReturnType<typeof paymentService.getRewards>>[number];
type WalletWithdrawal = NonNullable<Awaited<ReturnType<typeof paymentService.getWithdrawalRequests>>>[number];
type WalletModal = null | 'send' | 'withdraw' | 'pin';

const WalletScreen = React.memo(function WalletScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { t } = useLanguage();
  const [amount, setAmount] = useState('');
  const [topUpMethod, setTopUpMethod] = useState<'stripe' | 'cliq'>('stripe');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ kind: 'info' | 'error'; message: string } | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [pendingBalance, setPendingBalance] = useState<number>(0);
  const [transactions, setTransactions] = useState<WalletTx[]>([]);
  const [withdrawalRequests, setWithdrawalRequests] = useState<WalletWithdrawal[]>([]);
  const [withdrawalHistoryUnavailable, setWithdrawalHistoryUnavailable] = useState(false);
  const [rewards, setRewards] = useState<WalletReward[]>([]);
  const [activeModal, setActiveModal] = useState<WalletModal>(null);

  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendNote, setSendNote] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawBank, setWithdrawBank] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');

  const userId = mobileAuth.getUser()?.id ?? '';
  const numericAmount = Number(amount);
  const paymentReady = Boolean(waselMobileConfig.apiUrl || waselMobileConfig.hasFunctions);
  const validPayment = useMemo(
    () => Number.isFinite(numericAmount) && numericAmount >= 10,
    [numericAmount],
  );

  const loadWalletOverview = useCallback(async () => {
    if (!userId) return;
    const [balRes, txRes, rewardRes, withdrawalRes] = await Promise.all([
      paymentService.getWalletBalance(userId),
      paymentService.getTransactions(userId, 1, 15),
      paymentService.getRewards(userId),
      paymentService.getWithdrawalRequests(userId, 1, 20),
    ]);
    setBalance(balRes.available);
    setPendingBalance(balRes.pending);
    setTransactions(txRes);
    setRewards(rewardRes);
    setWithdrawalRequests(withdrawalRes ?? []);
    setWithdrawalHistoryUnavailable(withdrawalRes === null);
  }, [userId]);

  useEffect(() => {
    void loadWalletOverview();
  }, [loadWalletOverview]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') void loadWalletOverview();
    });
    return () => subscription.remove();
  }, [loadWalletOverview]);

  const startPayment = useCallback(async () => {
    if (!validPayment) {
      Alert.alert(t('wallet.validAmount'), t('wallet.validAmountMsg'));
      return;
    }
    if (!userId) {
      Alert.alert(t('wallet.signInRequired'), t('wallet.signInRequired'));
      return;
    }
    try {
      setLoading(true);
      setStatus(null);
      const session = await createTopUpSession({
        userId,
        amount: numericAmount,
        paymentMethod: topUpMethod,
      });
      if (!session.checkoutUrl) throw new Error('No checkout URL returned');
      setStatus({ kind: 'info', message: t('wallet.openingCheckout') });
      await Linking.openURL(session.checkoutUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus({ kind: 'error', message });
      Alert.alert(t('wallet.paymentFailed'), message);
    } finally {
      setLoading(false);
    }
  }, [numericAmount, topUpMethod, userId, validPayment, t]);

  const submitSend = useCallback(async () => {
    if (!userId) return;
    const amt = Number(sendAmount);
    if (!sendRecipient.trim() || !Number.isFinite(amt) || amt <= 0) {
      Alert.alert(t('wallet.sendInvalidTitle'), t('wallet.sendInvalidBody'));
      return;
    }
    setLoading(true);
    try {
      const res = await paymentService.sendMoney(userId, sendRecipient.trim(), amt, sendNote.trim() || undefined, pinInput || undefined);
      if (!res.success) throw new Error(res.error ?? t('wallet.sendFailed'));
      setActiveModal(null);
      setSendRecipient('');
      setSendAmount('');
      setSendNote('');
      setPinInput('');
      await loadWalletOverview();
      Alert.alert(t('wallet.sendSuccess'), t('wallet.sendSuccessBody').replace('{amount}', amt.toFixed(2)));
    } catch (err) {
      Alert.alert(t('wallet.sendFailed'), err instanceof Error ? err.message : t('wallet.sendFailedBody'));
    } finally {
      setLoading(false);
    }
  }, [loadWalletOverview, pinInput, sendAmount, sendNote, sendRecipient, userId]);

  const submitWithdraw = useCallback(async () => {
    if (!userId) return;
    const amt = Number(withdrawAmount);
    if (!withdrawBank.trim() || !Number.isFinite(amt) || amt <= 0) {
      Alert.alert(t('wallet.withdrawInvalidTitle'), t('wallet.withdrawInvalidBody'));
      return;
    }
    setLoading(true);
    try {
      const res = await paymentService.withdrawFunds(userId, amt, withdrawBank.trim(), 'bank_transfer', pinInput || undefined);
      if (!res.success) throw new Error(res.error ?? t('wallet.withdrawFailed'));
      setActiveModal(null);
      setWithdrawAmount('');
      setWithdrawBank('');
      setPinInput('');
      await loadWalletOverview();
      Alert.alert(t('wallet.withdrawSuccess'), t('wallet.withdrawSuccessBody'));
    } catch (err) {
      Alert.alert(t('wallet.withdrawFailed'), err instanceof Error ? err.message : t('wallet.withdrawFailedBody'));
    } finally {
      setLoading(false);
    }
  }, [loadWalletOverview, pinInput, userId, withdrawAmount, withdrawBank]);

  const submitPin = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await paymentService.setPin(userId, newPinInput.trim(), currentPinInput.trim() || undefined);
      if (!res.success) throw new Error(res.error ?? t('wallet.pinFailed'));
      setActiveModal(null);
      setNewPinInput('');
      setCurrentPinInput('');
      Alert.alert(t('wallet.pinSuccess'), t('wallet.pinSuccessBody'));
    } catch (err) {
      Alert.alert(t('wallet.pinFailed'), err instanceof Error ? err.message : t('wallet.pinFailedBody'));
    } finally {
      setLoading(false);
    }
  }, [currentPinInput, newPinInput, userId]);

  const handleClaimReward = useCallback(async (rewardId: string) => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await paymentService.claimReward(userId, rewardId);
      if (!res.success) throw new Error(res.error ?? t('wallet.rewardFailed'));
      await loadWalletOverview();
      Alert.alert(t('wallet.rewardSuccess'), t('wallet.rewardSuccessBody'));
    } catch (err) {
      Alert.alert(t('wallet.rewardFailed'), err instanceof Error ? err.message : t('wallet.rewardFailedBody'));
    } finally {
      setLoading(false);
    }
  }, [loadWalletOverview, userId]);

  return (
    <ScreenShell testID="wallet-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topRow}>
          <StatusPill
            label={paymentReady ? t('wallet.apiReady') : t('wallet.apiUrlMissing')}
            tone={paymentReady ? colors.green : colors.amber}
          />
          <Pressable onPress={() => navigation.navigate('PaymentMethods')} style={styles.linkBtn}>
            <Ionicons name="card" size={16} color={colors.teal} />
            <Text style={styles.linkBtnText}>البطاقات المحفوظة</Text>
          </Pressable>
        </View>

        <SectionHeader eyebrow={t('wallet.eyebrow')} title={t('wallet.title')} />

        <View style={styles.metricRow}>
          <MetricTile
            label="الرصيد المتاح"
            value={balance !== null ? `${balance.toFixed(2)} JOD` : '—'}
            tone={colors.teal}
          />
          <MetricTile
            label="معلّق / الضمان"
            value={`${pendingBalance.toFixed(2)} JOD`}
            tone={colors.gold}
          />
        </View>

        <PremiumPanel>
          <Text style={styles.panelHeading}>شحن المحفظة</Text>
          <View style={styles.methodRow}>
            {(['stripe', 'cliq'] as const).map(method => {
              const active = topUpMethod === method;
              return (
                <Pressable
                  key={method}
                  onPress={() => setTopUpMethod(method)}
                  style={[styles.methodChip, active && styles.methodChipActive]}
                >
                  <Text style={[styles.methodChipText, active && styles.methodChipTextActive]}>
                    {method === 'stripe' ? 'بطاقة / Apple Pay (Stripe)' : 'CliQ تحويل فوري'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="المبلغ بالدينار (10 JOD فأكثر)"
            placeholderTextColor={colors.muted}
            style={styles.input}
            testID="wallet-amount-input"
          />
          <PrimaryButton
            label={loading ? 'جاري التحويل للدفع...' : `شحن (${topUpMethod === 'cliq' ? 'CliQ' : 'Stripe'})`}
            icon="add-circle"
            tone={colors.teal}
            loading={loading}
            disabled={!validPayment || loading}
            onPress={() => void startPayment()}
            testID="wallet-topup-button"
          />
          {status ? (
            <StateNotice
              icon={status.kind === 'error' ? 'alert-circle' : 'checkmark-circle'}
              title={status.kind === 'error' ? t('wallet.paymentError') : t('wallet.paymentProcessing')}
              body={status.message}
              tone={status.kind === 'error' ? colors.red : colors.teal}
            />
          ) : null}
        </PremiumPanel>

        <View style={styles.quickGrid}>
          <PrimaryButton label={t('wallet.transferLabel')} variant="outline" tone={colors.blue} onPress={() => setActiveModal('send')} />
          <PrimaryButton label={t('wallet.withdrawLabel')} variant="outline" tone={colors.amber} onPress={() => setActiveModal('withdraw')} />
          <PrimaryButton label={t('wallet.pinLabel')} variant="outline" tone={colors.muted} onPress={() => setActiveModal('pin')} />
        </View>

        {rewards.length > 0 && (
          <PremiumPanel>
            <Text style={styles.panelHeading}>{t('wallet.rewardsTitle')}</Text>
            {rewards.map(r => (
              <View key={r.id} style={styles.txRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txTitle}>{r.title} ({r.amount.toFixed(2)} JOD)</Text>
                  <Text style={styles.txMeta}>{r.description}</Text>
                </View>
                {r.claimed ? (
                  <StatusPill label={t('wallet.rewardClaimed')} tone={colors.green} />
                ) : r.eligible ? (
                  <PrimaryButton label="استلام" tone={colors.teal} onPress={() => void handleClaimReward(r.id)} />
                ) : (
                  <StatusPill label="قيد التقدم" tone={colors.muted} />
                )}
              </View>
            ))}
          </PremiumPanel>
        )}

        <PremiumPanel>
          <Text style={styles.panelHeading}>{t('wallet.withdrawalsTitle')}</Text>
          {withdrawalHistoryUnavailable ? (
            <InfoCard icon="alert-circle" title={t('wallet.withdrawalsUnavailableTitle')} body={t('wallet.withdrawalsUnavailableBody')} tone={colors.amber} />
          ) : withdrawalRequests.length === 0 ? (
            <InfoCard icon="time-outline" title={t('wallet.withdrawalsEmptyTitle')} body={t('wallet.withdrawalsEmptyBody')} tone={colors.muted} />
          ) : withdrawalRequests.map(request => {
            const statusLabels: Record<WalletWithdrawal['status'], string> = {
              pending: t('wallet.withdrawStatusPending'),
              approved: t('wallet.withdrawStatusApproved'),
              rejected: t('wallet.withdrawStatusRejected'),
              completed: t('wallet.withdrawStatusCompleted'),
              failed: t('wallet.withdrawStatusFailed'),
            };
            return (
              <View key={request.id} style={styles.txRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txTitle}>{request.amountJod.toFixed(2)} JOD • {statusLabels[request.status]}</Text>
                  <Text style={styles.txMeta}>{new Date(request.createdAt).toLocaleDateString()} • {request.method.replace(/_/g, ' ')}</Text>
                  {request.payoutReference ? <Text style={styles.txMeta}>{t('wallet.payoutRef')} {request.payoutReference}</Text> : null}
                  {request.note ? <Text style={styles.txMeta}>{request.note}</Text> : null}
                  {!request.fundsReserved && ['pending', 'approved'].includes(request.status) ? <Text style={styles.txMeta}>{t('wallet.pendingReview')}</Text> : null}
                </View>
              </View>
            );
          })}
        </PremiumPanel>

        <PremiumPanel>
          <Text style={styles.panelHeading}>{t('wallet.transactionsTitle')}</Text>
          {transactions.length === 0 ? (
            <InfoCard icon="receipt" title={t('wallet.transactionsEmptyTitle')} body={t('wallet.transactionsEmptyBody')} tone={colors.muted} />
          ) : (
            transactions.map(tx => (
              <Pressable
                key={tx.id}
                style={styles.txRow}
                onPress={() =>
                  navigation.navigate('Receipt', {
                    paymentId: tx.id,
                    receiptData: {
                      rideId: tx.id,
                      date: new Date(tx.createdAt).toLocaleDateString(),
                      origin: tx.description,
                      destination: tx.status,
                      total: tx.amount.toFixed(2),
                      paymentMethod: tx.type,
                    },
                  })
                }
              >
                <View>
                  <Text style={styles.txTitle}>{tx.description}</Text>
                  <Text style={styles.txMeta}>{new Date(tx.createdAt).toLocaleDateString()} • {tx.status}</Text>
                </View>
                <Text style={[styles.txAmount, { color: tx.direction === 'credit' ? colors.green : colors.ink }]}>
                  {tx.direction === 'credit' ? '+' : '-'}{tx.amount.toFixed(2)} JOD
                </Text>
              </Pressable>
            ))
          )}
        </PremiumPanel>
      </ScrollView>

      <Modal visible={activeModal !== null} transparent animationType="fade" onRequestClose={() => setActiveModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {activeModal === 'send' && (
              <>
                <Text style={styles.panelHeading}>تحويل رصيد لمستخدم</Text>
                <TextInput style={styles.input} placeholder="معرف المستخدم أو البريد أو الهاتف" placeholderTextColor={colors.muted} value={sendRecipient} onChangeText={setSendRecipient} />
                <TextInput style={styles.input} placeholder="المبلغ (JOD)" placeholderTextColor={colors.muted} keyboardType="decimal-pad" value={sendAmount} onChangeText={setSendAmount} />
                <TextInput style={styles.input} placeholder="ملاحظة (اختياري)" placeholderTextColor={colors.muted} value={sendNote} onChangeText={setSendNote} />
                <TextInput style={styles.input} placeholder="رمز PIN (إن وُجد)" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={4} secureTextEntry value={pinInput} onChangeText={setPinInput} />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="إرسال" tone={colors.teal} loading={loading} onPress={() => void submitSend()} />
                </View>
              </>
            )}

            {activeModal === 'withdraw' && (
              <>
                <Text style={styles.panelHeading}>طلب سحب رصيد</Text>
                <TextInput style={styles.input} placeholder="رقم الآيبان / CliQ alias" placeholderTextColor={colors.muted} value={withdrawBank} onChangeText={setWithdrawBank} />
                <TextInput style={styles.input} placeholder="المبلغ (JOD)" placeholderTextColor={colors.muted} keyboardType="decimal-pad" value={withdrawAmount} onChangeText={setWithdrawAmount} />
                <TextInput style={styles.input} placeholder="رمز PIN (إن وُجد)" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={4} secureTextEntry value={pinInput} onChangeText={setPinInput} />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="إرسال الطلب" tone={colors.teal} loading={loading} onPress={() => void submitWithdraw()} />
                </View>
              </>
            )}

            {activeModal === 'pin' && (
              <>
                <Text style={styles.panelHeading}>تعيين أو تغيير رمز المحفظة</Text>
                <TextInput style={styles.input} placeholder="الرمز الحالي (اتركه فارغاً لأول مرة)" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={4} secureTextEntry value={currentPinInput} onChangeText={setCurrentPinInput} />
                <TextInput style={styles.input} placeholder="الرمز الجديد (4 أرقام)" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={4} secureTextEntry value={newPinInput} onChangeText={setNewPinInput} />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="حفظ الرمز" tone={colors.teal} loading={loading} onPress={() => void submitPin()} />
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.md, paddingBottom: spacing.xxl },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 6 },
  linkBtnText: { color: colors.teal, fontWeight: '700', fontSize: 13 },
  metricRow: { flexDirection: 'row', gap: spacing.sm },
  panelHeading: { fontSize: 16, fontWeight: '800', color: colors.ink, marginBottom: spacing.xs },
  methodRow: { flexDirection: 'row', gap: spacing.xs },
  methodChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
  },
  methodChipActive: { borderColor: colors.teal, backgroundColor: `${colors.teal}20` },
  methodChipText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  methodChipTextActive: { color: colors.teal },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  quickGrid: { gap: spacing.xs },
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    gap: spacing.sm,
  },
  txTitle: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  txMeta: { color: colors.textMuted, fontSize: 12 },
  txAmount: { fontSize: 14, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: spacing.lg },
  modalCard: { backgroundColor: colors.card, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.line, padding: spacing.lg, gap: spacing.md },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
});

export default WalletScreen;
