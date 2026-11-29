/**
 * WalletShared
 *
 * Shared wallet primitives used across the dashboard surface.
 */

import React, { type MouseEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Send,
  Gift,
  RefreshCw,
  TrendingUp,
  CheckCircle,
  Lock,
  Crown,
  Zap,
  CreditCard,
  type LucideIcon,
} from 'lucide-react';
import { WaselColors } from '../../../tokens/wasel-tokens';
import { C,  } from '../../../utils/wasel-ds';
import { tx as translate } from '../../../locales/tx';
import type { WalletTransaction } from '../../../services/wallet/walletTypes';

interface TxIconConfig {
  icon: LucideIcon;
  color: string;
  bgColor: string; // inline style value, not a Tailwind class
}

// Transaction styling by wallet event type
const PAYMENT_TX_ICON: TxIconConfig = {
  icon: CreditCard,
  color: WaselColors.error,
  bgColor: 'rgba(255,124,139,0.14)',
};

export const TX_ICONS: Record<string, TxIconConfig> = {
  topup:         { icon: Plus,          color: WaselColors.success, bgColor: 'rgba(114,199,13,0.12)' },
  payment:       PAYMENT_TX_ICON,
  earning:       { icon: TrendingUp,    color: WaselColors.teal,    bgColor: 'rgba(0,229,255,0.1)' },
  withdrawal:    { icon: ArrowUpRight,  color: WaselColors.warning, bgColor: 'rgba(255,138,11,0.12)' },
  refund:        { icon: RefreshCw,     color: WaselColors.info,    bgColor: 'rgba(0,229,255,0.1)' },
  send:          { icon: Send,          color: WaselColors.bronze,  bgColor: 'rgba(255,190,92,0.14)' },
  receive:       { icon: ArrowDownLeft, color: WaselColors.success, bgColor: 'rgba(114,199,13,0.12)' },
  reward:        { icon: Gift,          color: C.purple,            bgColor: 'rgba(143,166,255,0.12)' },
  subscription:  { icon: Crown,         color: WaselColors.bronze,  bgColor: 'rgba(255,190,92,0.14)' },
  escrow_hold:   { icon: Lock,          color: WaselColors.warning, bgColor: 'rgba(255,190,92,0.14)' },
  escrow_release:{ icon: CheckCircle,   color: WaselColors.success, bgColor: 'rgba(114,199,13,0.12)' },
  cashback:      { icon: Zap,           color: C.purple,            bgColor: 'rgba(143,166,255,0.12)' },
};

export const PIE_COLORS = ['var(--primary)', C.gold, C.green, C.purple, C.blue, C.warning, 'var(--destructive)'];

const TX_STATUS_META: Record<string, { label: string; className: string }> = {
  pending:    { label: 'Pending',    className: 'text-[#FFBE5C] border-[#FFBE5C]/30 bg-[rgba(255,190,92,0.14)]' },
  processing: { label: 'Processing', className: 'text-[#00E5FF] border-[#00E5FF]/30 bg-[rgba(0,229,255,0.10)]' },
  authorized: { label: 'Authorized', className: 'text-[#00E5FF] border-[#00E5FF]/30 bg-[rgba(0,229,255,0.10)]' },
  posted:     { label: 'Posted',     className: 'text-[#00E5FF] border-[#00E5FF]/30 bg-[rgba(0,229,255,0.10)]' },
  completed:  { label: 'Completed',  className: 'text-[#72C70D] border-[#72C70D]/30 bg-[rgba(114,199,13,0.12)]' },
  captured:   { label: 'Captured',   className: 'text-[#72C70D] border-[#72C70D]/30 bg-[rgba(114,199,13,0.12)]' },
  refunded:   { label: 'Refunded',   className: 'text-[#00E5FF] border-[#00E5FF]/30 bg-[rgba(0,229,255,0.10)]' },
  failed:     { label: 'Failed',     className: 'text-[#FF7C8B] border-[#FF7C8B]/30 bg-[rgba(255,124,139,0.14)]' },
};

const COMPLETED_STATUS_META = {
  label: 'Completed',
  className: 'text-[#72C70D] border-[#72C70D]/30 bg-[rgba(114,199,13,0.12)]',
};

// Shared transaction row used across wallet tabs
export const TransactionRow = React.memo(({
  tx: transaction,
  isRTL,
  jodLabel,
}: {
  tx: WalletTransaction;
  isRTL: boolean;
  jodLabel: string;
}) => {
  const txType = transaction.type || 'payment';
  const iconCfg = TX_ICONS[txType] ?? PAYMENT_TX_ICON;
  const Icon = iconCfg.icon;
  const amount = transaction.amount ?? 0;
  const isPositive = amount > 0;
  const date = new Date(transaction.createdAt);
  const statusKey = String(transaction.status ?? 'completed').toLowerCase();
  const statusMeta = TX_STATUS_META[statusKey] ?? COMPLETED_STATUS_META;
  const reference = transaction.id;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-3 py-3 border-b border-border/50 last:border-0"
    >
      <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: iconCfg.bgColor }}>
        <Icon className="w-5 h-5" style={{ color: iconCfg.color }} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{transaction.description}</p>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <p className="text-xs text-muted-foreground">
            {date.toLocaleDateString(isRTL ? 'ar-JO' : 'en-US', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusMeta.className}`}
          >
            {statusMeta.label}
          </span>
          {reference ? (
            <span className="text-[10px] text-muted-foreground/80">
              {translate('walletShared.ref')}
              {String(reference).slice(-8)}
            </span>
          ) : null}
        </div>
      </div>
      <span
        className="text-sm font-bold tabular-nums"
        style={{ color: isPositive ? '#72C70D' : '#FF7C8B' }}
      >
        {isPositive ? '+' : ''}
        {amount.toFixed(2)} {jodLabel}
      </span>
    </motion.div>
  );
});

// Shared modal shell for wallet actions
export function ActionModal({
  show,
  onClose,
  title,
  children,
}: {
  show: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => { void onClose(); }}
        >
          <motion.div
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 100, opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="w-full max-w-md rounded-2xl border border-border/50 p-6 space-y-4"
            style={{ background: WaselColors.navyCard }}
            onClick={(e: MouseEvent) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-foreground">{title}</h3>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

