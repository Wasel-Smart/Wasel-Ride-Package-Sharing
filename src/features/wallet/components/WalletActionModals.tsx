import type React from 'react';
import { CreditCard, Landmark, Smartphone, Zap } from 'lucide-react';
import { Label } from '../../../components/ui/label';
import { WaselButton } from '../../../components/wasel-ui/WaselButton';
import { WaselColors } from '../../../tokens/wasel-tokens';
import { ActionModal as SharedActionModal } from './WalletShared';
import { tx } from '../../../locales/tx';

/** Accepts a Supabase UUID, an E.164 phone number, or an email address. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const inputStyle = (error?: boolean): React.CSSProperties => ({
  width: '100%',
  marginTop: 4,
  padding: '10px 12px',
  borderRadius: 8,
  border: `1px solid ${error ? 'var(--destructive)' : 'var(--border)'}`,
  background: 'var(--background)',
  color: 'var(--foreground)',
  fontSize: '0.875rem',
  fontFamily: 'inherit',
  outline: 'none',
  boxSizing: 'border-box' as const,
  direction: 'inherit' as const,
});

const E164_RE = /^\+[1-9]\d{6,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function isValidRecipient(value: string): boolean {
  const v = value.trim();
  return UUID_RE.test(v) || E164_RE.test(v) || EMAIL_RE.test(v);
}

type AmountLimits = {
  minimum: number;
  maximum: number;
  minMessage: string;
  maxMessage: string;
  invalidMessage: string;
};

function amountError(value: string, limits: AmountLimits): string | undefined {
  if (!value.trim()) {return undefined;}
  const amount = Number(value);
  if (!Number.isFinite(amount)) {return limits.invalidMessage;}
  if (amount < limits.minimum) {return limits.minMessage;}
  if (amount > limits.maximum) {return limits.maxMessage;}
  return undefined;
}

type WalletActionModalsProps = {
  actionLoading: boolean;
  balance: number;
  canWithdraw: boolean;
  isRTL: boolean;
  pinValue: string;
  currentPinValue: string;
  setCurrentPinValue: (value: string) => void;
  sendAmount: string;
  sendNote: string;
  sendRecipient: string;
  setPinValue: (value: string) => void;
  setSendAmount: (value: string) => void;
  setSendNote: (value: string) => void;
  setSendRecipient: (value: string) => void;
  setShowPinSetup: (value: boolean) => void;
  setShowSend: (value: boolean) => void;
  setShowTopUp: (value: boolean) => void;
  setShowWithdraw: (value: boolean) => void;
  setTopUpAmount: (value: string) => void;
  setTopUpMethod: (value: string) => void;
  setWithdrawAmount: (value: string) => void;
  setWithdrawBank: (value: string) => void;
  setWithdrawMethod: (value: string) => void;
  showPinSetup: boolean;
  showSend: boolean;
  showTopUp: boolean;
  showWithdraw: boolean;
  t: Record<string, string>;
  topUpAmount: string;
  topUpMethod: string;
  walletData: { pinSet?: boolean } | null;
  withdrawAmount: string;
  withdrawBank: string;
  withdrawMethod: string;
  onSend: () => void;
  onSetPin: () => void;
  onTopUp: () => void;
  onWithdraw: () => void;
};

export function WalletActionModals({
  actionLoading,
  balance,
  canWithdraw,
  isRTL,
  pinValue,
  currentPinValue,
  setCurrentPinValue,
  sendAmount,
  sendNote,
  sendRecipient,
  setPinValue,
  setSendAmount,
  setSendNote,
  setSendRecipient,
  setShowPinSetup,
  setShowSend,
  setShowTopUp,
  setShowWithdraw,
  setTopUpAmount,
  setTopUpMethod,
  setWithdrawAmount,
  setWithdrawBank,
  setWithdrawMethod,
  showPinSetup,
  showSend,
  showTopUp,
  showWithdraw,
  t,
  topUpAmount,
  topUpMethod,
  walletData,
  withdrawAmount,
  withdrawBank,
  withdrawMethod,
  onSend,
  onSetPin,
  onTopUp,
  onWithdraw,
}: WalletActionModalsProps) {
  void isRTL;

  const addMoneyLabel = t.addMoney ?? 'Add money';
  const withdrawLabel = t.withdraw ?? 'Withdraw';
  const sendMoneyLabel = t.sendMoney ?? 'Send money';
  const setPinLabel = t.setPin ?? 'Set PIN';
  const changePinLabel = t.changePin ?? 'Change PIN';
  const topUpAmountError = amountError(
    topUpAmount,
    {
      minimum: 1,
      maximum: 2000,
      minMessage: t.minTopUp ?? 'Minimum top-up is JOD 1',
      maxMessage: t.maxTopUp ?? 'Maximum top-up is JOD 2,000',
      invalidMessage: t.invalidAmount ?? 'Enter a valid amount',
    },
  );
  const withdrawAmountError = amountError(
    withdrawAmount,
    {
      minimum: 1,
      maximum: 2000,
      minMessage: t.minWithdraw ?? 'Minimum withdrawal is JOD 1',
      maxMessage: t.maxWithdraw ?? 'Maximum withdrawal is JOD 2,000',
      invalidMessage: t.invalidAmount ?? 'Enter a valid amount',
    },
  );
  const sendAmountError = amountError(
    sendAmount,
    {
      minimum: 1,
      maximum: 1000,
      minMessage: t.minTransfer ?? 'Minimum transfer is JOD 1',
      maxMessage: t.maxTransfer ?? 'Maximum transfer is JOD 1,000',
      invalidMessage: t.invalidAmount ?? 'Enter a valid amount',
    },
  );
  const invalidTopUpAmount = Boolean(topUpAmountError);
  const invalidWithdrawAmount = Boolean(withdrawAmountError);
  const invalidSendAmount = Boolean(sendAmountError);

  return (
    <>
      <SharedActionModal show={showTopUp} onClose={() => setShowTopUp(false)} title={addMoneyLabel}>
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2">
            {[5, 10, 20, 50].map(amt => (
              <button
                key={amt}
                type="button"
                onClick={() => setTopUpAmount(String(amt))}
                style={{
                  padding: '6px 0',
                  borderRadius: 8,
                  border: `1px solid ${topUpAmount === String(amt) ? 'var(--primary)' : 'var(--border)'}`,
                  background: topUpAmount === String(amt) ? 'var(--primary)' : 'transparent',
                  color: topUpAmount === String(amt) ? 'var(--background)' : 'var(--foreground)',
                  fontSize: '0.875rem',
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  transition: 'all 0.15s',
                }}
              >
                {amt}
              </button>
            ))}
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">{t.topUpAmount}</Label>
            <input
              type="number"
              value={topUpAmount}
              min="1"
              max="2000"
              step="0.01"
              onChange={e => setTopUpAmount(e.target.value)}
              style={inputStyle(invalidTopUpAmount)}
              placeholder="0.00"
              aria-invalid={invalidTopUpAmount}
              aria-describedby="topup-amount-error"
            />
            {invalidTopUpAmount && (
              <p id="topup-amount-error" role="alert" className="mt-1 text-xs text-destructive">
                {topUpAmountError}
              </p>
            )}
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">{t.paymentMethod}</Label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {[
                { id: 'card', label: t.card, icon: CreditCard },
                { id: 'apple_pay', label: t.applePay, icon: Smartphone },
                { id: 'bank_transfer', label: t.bankTransfer, icon: Landmark },
                { id: 'cliq', label: t.cliq, icon: Zap },
              ].map(method => (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => { void setTopUpMethod(method.id); }}
                  className={`flex items-center gap-2 rounded-lg border p-3 text-sm transition-all ${topUpMethod === method.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-[var(--wasel-cyan)]/60'}`}
                >
                  <method.icon className="h-4 w-4" />
                  {method.label}
                </button>
              ))}
            </div>
          </div>
          <WaselButton
            onClick={() => { void onTopUp(); }}
            disabled={actionLoading || !topUpAmount.trim() || invalidTopUpAmount}
            style={{ width: '100%', background: WaselColors.teal }}
          >
            {actionLoading
              ? t.processing
              : `${t.topUp} ${topUpAmount ? `${topUpAmount} ${t.jod}` : ''}`}
          </WaselButton>
        </div>
      </SharedActionModal>

      <SharedActionModal
        show={showWithdraw}
        onClose={() => setShowWithdraw(false)}
        title={withdrawLabel}
      >
        <div className="space-y-3">
          {!canWithdraw ? (
            <p role="status" className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              {t.withdrawUnavailableHint ?? 'Withdrawals are temporarily unavailable.'}
            </p>
          ) : null}
          <div>
            <Label className="text-xs text-muted-foreground">{t.withdrawAmount}</Label>
            <input
              type="number"
              value={withdrawAmount}
              min="1"
              max="2000"
              step="0.01"
              onChange={e => setWithdrawAmount(e.target.value)}
              disabled={!canWithdraw}
              style={inputStyle(invalidWithdrawAmount)}
              placeholder="0.00"
              aria-invalid={invalidWithdrawAmount}
              aria-describedby="withdraw-amount-error"
            />
            {invalidWithdrawAmount && (
              <p id="withdraw-amount-error" role="alert" className="mt-1 text-xs text-destructive">
                {withdrawAmountError}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {t.availableLabel}: {balance.toFixed(2)} {t.jod}
            </p>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">{t.bankAccount}</Label>
            <input
              value={withdrawBank}
              onChange={e => setWithdrawBank(e.target.value)}
              disabled={!canWithdraw}
              style={inputStyle()}
              placeholder={tx('walletActionModals.jo12abcd')}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'instant', label: t.instant, fee: '0.50 JOD' },
              { id: 'bank_transfer', label: t.standard, fee: t.freeLabel },
            ].map(method => (
              <button
                key={method.id}
                type="button"
                onClick={() => { void setWithdrawMethod(method.id); }}
                disabled={!canWithdraw}
                className={`rounded-lg border p-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50 ${withdrawMethod === method.id ? 'border-primary bg-primary/10' : 'border-border hover:border-[var(--wasel-cyan)]/60'}`}
              >
                <p className="text-sm font-medium">{method.label}</p>
                <p className="text-xs text-muted-foreground">{method.fee}</p>
              </button>
            ))}
          </div>
          <WaselButton
            onClick={() => { void onWithdraw(); }}
            disabled={actionLoading || !canWithdraw || !withdrawAmount.trim() || invalidWithdrawAmount || !withdrawBank.trim()}
            style={{ width: '100%', background: WaselColors.bronze }}
          >
            {actionLoading ? t.processing : t.confirmWithdraw}
          </WaselButton>
        </div>
      </SharedActionModal>

      <SharedActionModal show={showSend} onClose={() => setShowSend(false)} title={sendMoneyLabel}>
        <div className="space-y-3">
          <div>
            <Label className="text-xs text-muted-foreground">{t.recipientId}</Label>
            <input
              value={sendRecipient}
              onChange={e => setSendRecipient(e.target.value)}
              style={inputStyle(sendRecipient !== '' && !isValidRecipient(sendRecipient))}
              placeholder={t.userIdPlaceholder}
              aria-invalid={sendRecipient !== '' && !isValidRecipient(sendRecipient)}
              aria-describedby="send-recipient-error"
            />
            {sendRecipient !== '' && !isValidRecipient(sendRecipient) && (
              <p id="send-recipient-error" role="alert" className="mt-1 text-xs text-destructive">
                {t.invalidRecipient ?? 'Enter a valid user ID, phone number (+9647…), or email'}
              </p>
            )}
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">{t.sendAmount}</Label>
            <input
              type="number"
              value={sendAmount}
              min="1"
              max="1000"
              step="0.01"
              onChange={e => setSendAmount(e.target.value)}
              style={inputStyle(invalidSendAmount)}
              placeholder="0.00"
              aria-invalid={invalidSendAmount}
              aria-describedby="send-amount-error"
            />
            {invalidSendAmount && (
              <p id="send-amount-error" role="alert" className="mt-1 text-xs text-destructive">
                {sendAmountError}
              </p>
            )}
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">{t.noteOptional}</Label>
            <input
              value={sendNote}
              onChange={e => setSendNote(e.target.value)}
              style={inputStyle()}
              placeholder={t.notePlaceholder}
            />
          </div>
          <WaselButton
            onClick={() => { void onSend(); }}
            disabled={actionLoading || !sendRecipient.trim() || !isValidRecipient(sendRecipient) || !sendAmount.trim() || invalidSendAmount}
            style={{ width: '100%', background: WaselColors.teal }}
          >
            {actionLoading
              ? t.processing
              : `${t.confirmSend} ${sendAmount ? `${sendAmount} ${t.jod}` : ''}`}
          </WaselButton>
        </div>
      </SharedActionModal>

      <SharedActionModal
        show={showPinSetup}
        onClose={() => {
          setShowPinSetup(false);
          setPinValue('');
          setCurrentPinValue('');
        }}
        title={walletData?.pinSet ? changePinLabel : setPinLabel}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t.pinDescription}</p>
          {walletData?.pinSet && (
            <div>
              <Label className="text-xs text-muted-foreground">
                {t.currentPin ?? 'Current PIN'}
              </Label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={currentPinValue}
                onChange={e => setCurrentPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                style={{ ...inputStyle(), textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.5em' }}
                placeholder={t.maskedPin}
                autoComplete="current-password"
              />
            </div>
          )}
          <div className="flex justify-center gap-3">
            {[0, 1, 2, 3].map(index => (
              <div
                key={index}
                className={`flex h-14 w-12 items-center justify-center rounded-xl border-2 text-2xl font-bold transition-all ${pinValue.length > index ? 'border-primary text-foreground' : 'border-border text-transparent'}`}
              >
                {pinValue[index] ? '•' : ''}
              </div>
            ))}
          </div>
          <input
            type="tel"
            maxLength={4}
            value={pinValue}
            onChange={e => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
            style={{ ...inputStyle(), textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.5em' }}
            placeholder={t.maskedPin}
            autoFocus
          />
          <WaselButton
            onClick={() => { void onSetPin(); }}
            disabled={
              actionLoading ||
              pinValue.length !== 4 ||
              Boolean(walletData?.pinSet && currentPinValue.length !== 4)
            }
            style={{ width: '100%', background: WaselColors.teal }}
          >
            {actionLoading ? t.processing : t.setPin}
          </WaselButton>
        </div>
      </SharedActionModal>
    </>
  );
}
