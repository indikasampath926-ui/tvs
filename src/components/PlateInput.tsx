'use client';

import { useRef, useState } from 'react';
import { PLATE_HINT, PROVINCES, UNREG_MAX, UNREG_PREFIX, isUnregistered, isValidPlate, tidyUnreg } from '@/lib/plate';
import { inputCls } from './ui';

/** "WPBAA" → "WP BAA" (a province code in front gets a space); "baa" → "BAA". */
function tidyLetters(raw: string) {
  const s = raw.toUpperCase().replace(/[^A-Z]/g, '');
  if (s.length >= 4 && (PROVINCES as readonly string[]).includes(s.slice(0, 2))) return `${s.slice(0, 2)} ${s.slice(2)}`;
  return s;
}

/** Split a saved plate ("WP BAA-4821", "12-3456") into its two boxes. */
function split(plate: string): [string, string] {
  const m = plate.toUpperCase().match(/^(.*?)[\s-]*(\d{4})$/);
  if (m) return [m[1].replace(/[^A-Z0-9 ]/g, '').trim(), m[2]];
  return [
    plate
      .toUpperCase()
      .replace(/[^A-Z ]/g, '')
      .trim(),
    plate.replace(/\D/g, '').slice(0, 4),
  ];
}

/**
 * Registration plate in two boxes — English letters | numbers — joined as "WP BAA-4821".
 * The first box takes letters only (old number-only plates: digits only), the second takes 4 digits.
 * Works inside a <form> via `name` (a hidden field holds the joined plate), or controlled via `value`/`onChange`.
 */
export function PlateInput({
  name,
  value,
  onChange,
  required,
  defaultValue,
}: {
  name?: string;
  value?: string;
  onChange?: (plate: string) => void;
  required?: boolean;
  defaultValue?: string;
}) {
  const start = value ?? defaultValue ?? '';
  const [init] = useState(() => (isUnregistered(start) ? (['', ''] as [string, string]) : split(start)));
  const [letters, setLetters] = useState(init[0]);
  const [digits, setDigits] = useState(init[1]);
  // Bike without a number plate yet: one box for whatever number the shop uses (chassis no, temporary no …).
  const [unreg, setUnreg] = useState(() => isUnregistered(start));
  const [unregNo, setUnregNo] = useState(() => (isUnregistered(start) ? start.slice(UNREG_PREFIX.length + 1) : ''));
  const numRef = useRef<HTMLInputElement>(null);

  const join = (l: string, d: string) => {
    const lt = /^\d/.test(l) ? l.replace(/\D/g, '') : tidyLetters(l);
    return lt || d ? `${lt}-${d}` : '';
  };
  const unregPlate = (n: string) => (n.trim() ? `${UNREG_PREFIX} ${n.trim()}` : '');
  const plate = unreg ? unregPlate(unregNo) : join(letters, digits);
  const complete = !!letters && digits.length === 4;
  const invalid = complete && !isValidPlate(plate);

  const update = (l: string, d: string) => {
    setLetters(l);
    setDigits(d);
    onChange?.(join(l, d));
  };

  const unregToggle = (
    <label className="mt-1 flex w-fit cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
      <input
        type="checkbox"
        checked={unreg}
        onChange={(e) => {
          setUnreg(e.target.checked);
          onChange?.(e.target.checked ? unregPlate(unregNo) : join(letters, digits));
        }}
        className="h-3.5 w-3.5 rounded accent-blue-600"
      />
      Unregistered bike (no number plate yet)
    </label>
  );

  if (unreg)
    return (
      <div>
        <input
          value={unregNo}
          onChange={(e) => {
            const v = tidyUnreg(e.target.value);
            setUnregNo(v);
            onChange?.(unregPlate(v));
          }}
          required={required}
          autoFocus
          maxLength={UNREG_MAX}
          autoComplete="off"
          aria-label="Unregistered number"
          placeholder="Unregistered no. — e.g. chassis no."
          className={`${inputCls} font-semibold tracking-wider uppercase`}
        />
        {name && <input type="hidden" name={name} value={plate} />}
        <p className="mt-0.5 text-[10px] text-slate-400">Saved as {plate || `${UNREG_PREFIX} …`} — search by this number anywhere.</p>
        {unregToggle}
      </div>
    );

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <input
          value={letters}
          onChange={(e) => {
            const raw = e.target.value.toUpperCase();
            // Old number-only plates start with a digit: keep digits only; otherwise English letters (and a space).
            const isOld = /^\d/.test(raw);
            const clean = isOld
              ? raw.replace(/\D/g, '').slice(0, 3)
              : raw
                  .replace(/[^A-Z ]/g, '')
                  .replace(/\s+/g, ' ')
                  .slice(0, 6);
            // A digit typed after the letters jumps to the number box.
            const jump = !isOld && /\d/.test(raw);
            update(clean, jump ? (digits + raw.replace(/\D/g, '')).slice(0, 4) : digits);
            if (jump) numRef.current?.focus();
          }}
          onBlur={() => !/^\d/.test(letters) && update(tidyLetters(letters), digits)}
          required={required}
          autoComplete="off"
          aria-label="Plate letters"
          placeholder="WP BAA"
          className={`${inputCls} w-28 text-center font-semibold tracking-wider uppercase`}
        />
        <span className="font-bold text-slate-400">-</span>
        <input
          ref={numRef}
          value={digits}
          onChange={(e) => update(letters, e.target.value.replace(/\D/g, '').slice(0, 4))}
          onKeyDown={(e) => {
            // Backspace in an empty number box goes back to the letters.
            if (e.key === 'Backspace' && !digits) (e.currentTarget.previousElementSibling?.previousElementSibling as HTMLInputElement | null)?.focus();
          }}
          required={required || !!letters}
          inputMode="numeric"
          pattern="[0-9]{4}"
          title="4 numbers, e.g. 4821"
          autoComplete="off"
          aria-label="Plate numbers"
          placeholder="4821"
          className={`${inputCls} w-24 text-center font-semibold tracking-wider ${invalid ? 'border-rose-400' : ''}`}
        />
      </div>
      {name && <input type="hidden" name={name} value={plate} />}
      <p className={`mt-0.5 text-[10px] ${invalid ? 'font-medium text-rose-600' : 'text-slate-400'}`}>
        {invalid ? `"${plate}" is not a valid plate. ${PLATE_HINT}` : 'Letters  -  4 numbers  (e.g. WP BAA - 4821)'}
      </p>
      {unregToggle}
    </div>
  );
}
