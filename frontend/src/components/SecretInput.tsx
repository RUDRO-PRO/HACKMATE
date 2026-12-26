'use client';

import { useId, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'id'> & { label: string };

export default function SecretInput({ label, ...props }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  function toggle() {
    const field = input.current;
    if (!field) return;
    const { selectionStart, selectionEnd, selectionDirection } = field;
    setVisible(value => !value);
    field.focus({ preventScroll: true });
    if (selectionStart !== null && selectionEnd !== null) {
      field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
    }
  }

  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="hm-secret">
        <input {...props} ref={input} id={id} type={visible ? 'text' : 'password'}
          autoCorrect="off" autoCapitalize="none" spellCheck={false} />
        <button type="button" title={`${visible ? 'Hide' : 'Show'} ${label}`} aria-controls={id} aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
          onPointerDown={event => event.preventDefault()} onClick={toggle}>
          <Icon size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
