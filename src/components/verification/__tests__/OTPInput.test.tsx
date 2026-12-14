import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { OTPInput } from '../OTPInput';

describe('OTPInput', () => {
  it('accepts a six digit code and rejects non-numeric input', () => {
    const onComplete = vi.fn();
    render(<OTPInput onComplete={onComplete} />);

    fireEvent.change(screen.getByLabelText('Digit 1'), { target: { value: 'a' } });
    expect(screen.getByLabelText('Digit 1')).toHaveValue('');

    for (const [index, digit] of [...'638204'].entries()) {
      fireEvent.change(screen.getByLabelText(`Digit ${index + 1}`), { target: { value: digit } });
    }

    expect(onComplete).toHaveBeenCalledWith('638204');
  });

  it('keeps resend unavailable until a resend handler is supplied', () => {
    render(<OTPInput onComplete={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Resend code' })).not.toBeInTheDocument();
  });
});
