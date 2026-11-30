import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';

interface CodeDigitInputProps {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
}

export function CodeDigitInput({
  value,
  onChange,
  onComplete,
  disabled = false,
}: CodeDigitInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.replace(/\D/g, '').slice(0, 4).padEnd(4, ' ').split('');

  const updateAt = (index: number, char: string) => {
    const clean = char.replace(/\D/g, '');
    const current = value.replace(/\D/g, '').slice(0, 4).split('');
    while (current.length < 4) current.push('');
    current[index] = clean.slice(-1);
    const joined = current.join('').slice(0, 4);
    onChange(joined);

    if (clean && index < 3) {
      inputsRef.current[index + 1]?.focus();
    }
    if (joined.length === 4 && onComplete) {
      onComplete(joined);
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      const currentDigits = value.replace(/\D/g, '');
      if (!digits[index]?.trim() && index > 0) {
        e.preventDefault();
        const nextVal = currentDigits.slice(0, index - 1) + currentDigits.slice(index);
        onChange(nextVal);
        inputsRef.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 3) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(3, pasted.length);
    inputsRef.current[focusIdx]?.focus();
    if (pasted.length === 4 && onComplete) {
      onComplete(pasted);
    }
  };

  return (
    <div className="grid grid-cols-4 gap-2.5 sm:gap-3" role="group" aria-label="4-digit queue code">
      {[0, 1, 2, 3].map((idx) => {
        const char = digits[idx]?.trim() || '';
        return (
          <input
            key={idx}
            ref={(el) => {
              inputsRef.current[idx] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={1}
            disabled={disabled}
            aria-label={`Queue code digit ${idx + 1}`}
            value={char}
            onChange={(e) => updateAt(idx, e.target.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            onPaste={handlePaste}
            placeholder="•"
            className="h-14 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 text-center font-mono text-2xl font-bold text-slate-900 tabular-nums transition-colors placeholder:text-slate-300 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/15 focus:outline-none sm:h-15"
          />
        );
      })}
    </div>
  );
}
