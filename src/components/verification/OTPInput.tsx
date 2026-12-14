import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '../ui/button';
import { F } from '../../utils/wasel-ds';

interface OTPInputProps {
  length?: number;
  onComplete: (code: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
  resendCountdown?: number;
  onResend?: () => void;
}

export function OTPInput({
  length = 6,
  onComplete,
  autoFocus = false,
  disabled = false,
  resendCountdown = 0,
  onResend,
}: OTPInputProps) {
  const [values, setValues] = useState<string[]>(Array(length).fill(''));
  const [focusedIndex, setFocusedIndex] = useState(0);
  const inputsRef = useRef<(HTMLInputElement | null)[]>(Array(length).fill(null));
  useEffect(() => {
    if (autoFocus && inputsRef.current[0]) {
      inputsRef.current[0]?.focus();
    }
  }, [autoFocus]);

  const handleChange = useCallback((index: number, value: string) => {
    if (disabled) {return;}
    const sanitized = value.replace(/\D/g, '').slice(0, 1);
    const nextValues = [...values];
    nextValues[index] = sanitized;
    setValues(nextValues);

    if (sanitized && index < length - 1) {
      inputsRef.current[index + 1]?.focus();
    } else if (!sanitized && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }

    if (nextValues.every(v => v)) {
      onComplete(nextValues.join(''));
    }
  }, [values, length, onComplete, disabled]);

  const handleKeyDown = useCallback((index: number, e: React.KeyboardEvent) => {
    if (disabled) {return;}
    if (e.key === 'Backspace' && !values[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < length - 1) {
      inputsRef.current[index + 1]?.focus();
    } else if (e.key === 'Delete' && !values[index] && index < length - 1) {
      inputsRef.current[index + 1]?.focus();
    }
  }, [values, disabled]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    if (disabled) {return;}
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    const chars = pasted.split('');
    const nextValues = [...values];
    chars.forEach((char, i) => {
      if (i < length) {nextValues[i] = char;}
    });
    setValues(nextValues);

    const nextEmptyIndex = nextValues.findIndex(v => !v);
    const focusIndex = nextEmptyIndex === -1 ? length - 1 : nextEmptyIndex;
    inputsRef.current[focusIndex]?.focus();

    if (nextValues.every(v => v)) {
      onComplete(nextValues.join(''));
    }
  }, [disabled, length, values, onComplete]);

  const handleResend = useCallback(() => {
    if (resendCountdown > 0 || disabled) {return;}
    onResend?.();
  }, [resendCountdown, disabled, onResend]);

  return (
    <div className="flex flex-col items-center gap-4" role="group" aria-label="Verification code">
      <div className="flex items-center gap-3" role="group" aria-label="Enter the 6-digit code">
        {Array.from({ length }, (_, i) => (
          <input
            key={i}
            ref={el => { inputsRef.current[i] = el; }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={1}
            value={values[i]}
            onChange={e => handleChange(i, e.target.value)}
            onKeyDown={e => handleKeyDown(i, e)}
            onPaste={handlePaste}
            onFocus={() => setFocusedIndex(i)}
            disabled={disabled}
            autoComplete="one-time-code"
            aria-label={`Digit ${i + 1}`}
            aria-describedby="otp-hint"
            className={`w-10 h-12 sm:w-12 sm:h-14 text-center text-2xl sm:text-3xl font-bold rounded-xl border-2 transition-all
              ${values[i] ? 'border-emerald-500 bg-emerald-500/5 text-emerald-700' :
                focusedIndex === i ? 'border-primary bg-primary/5' :
                'border-border/60 bg-background'} 
              ${disabled ? 'opacity-50 cursor-not-allowed' : 'hover:border-primary/50'}
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20`}
            style={{ fontFamily: F }}
          />
        ))}
      </div>

      <div className="flex items-center justify-center gap-4 text-sm">
        {onResend && resendCountdown > 0 ? (
          <span className="text-muted-foreground" aria-live="polite">
            {t('otp.resendIn', { seconds: resendCountdown })}
          </span>
        ) : onResend ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleResend}
            disabled={disabled}
            className="gap-1"
          >
            <RotateCcw className="h-3 w-3" />
            {t('otp.resendCode')}
          </Button>
        ) : null}

        {!disabled && (
          <span id="otp-hint" className="text-[11px] text-muted-foreground" aria-hidden="true">
            {t('otp.hint')}
          </span>
        )}
      </div>

    </div>
  );
}

function t(key: string, params?: Record<string, string | number>): string {
  const translations: Record<string, string> = {
    'otp.resendIn': 'Resend in {seconds}s',
    'otp.resendCode': 'Resend code',
    'otp.hint': 'Enter the 6-digit code sent via SMS',
  };
  let text = translations[key] || key;
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    });
  }
  return text;
}
