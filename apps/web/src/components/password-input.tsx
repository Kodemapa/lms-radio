'use client';

import { Input } from '@obgyn/ui';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';

/** Password box with a show/hide eye toggle. */
export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  labels,
  ...rest
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  labels: (key: 'showPassword' | 'hidePassword') => string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        required
        className="pe-11"
        value={value}
        {...rest}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-e-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={visible ? labels('hidePassword') : labels('showPassword')}
        aria-pressed={visible}
        aria-controls={id}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
      </button>
    </div>
  );
}
