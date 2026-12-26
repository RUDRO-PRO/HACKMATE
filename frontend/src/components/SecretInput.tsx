'use client';

import { useId, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'id'> & { label: string };

export default function SecretInput({ label, ...props }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const keys = props.name === 'pin';
  const value = String(props.value ?? '');
  const [caret,setCaret] = useState(0);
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
      <div className={keys?'hm-secret keys':'hm-secret'}>
        {keys && <div className="keycaps" aria-hidden="true">{Array.from({length:6},(_,i)=>
          <span key={i} className={Math.min(caret,5)===i?'current':''}>{value[i] && (visible?value[i]:'•')}</span>)}</div>}
        <input {...props}
          onSelect={e=>setCaret(e.currentTarget.selectionStart ?? 0)}
          onClick={e=>{
            if (!keys) return;
            const rect=e.currentTarget.getBoundingClientRect();
            const index=Math.min(value.length,Math.floor((e.clientX-rect.left)*6/rect.width));
            e.currentTarget.setSelectionRange(index,index);
          }} ref={input} id={id} type={visible ? 'text' : 'password'}
          autoCorrect="off" autoCapitalize="none" spellCheck={false} />
        <button type="button" title={`${visible ? 'Hide' : 'Show'} ${label}`} aria-controls={id} aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
          onPointerDown={event => event.preventDefault()} onClick={toggle}>
          <Icon size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
