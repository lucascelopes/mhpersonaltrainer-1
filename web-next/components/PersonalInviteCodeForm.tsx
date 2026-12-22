'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { parsePersonalInviteCode } from '@/lib/services/personalInvite';

export default function PersonalInviteCodeForm({ buttonClassName }: { buttonClassName: string }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parsePersonalInviteCode(code);
    if (parsed === null) {
      setError('Digite o código numérico fornecido pelo seu personal.');
      return;
    }
    setError('');
    router.push(`/invite?code=${parsed}`);
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label className="auth-field">
        <span>Código do personal</span>
        <input className="auth-input" type="text" inputMode="numeric" placeholder="Ex.: 1234"
          maxLength={10} value={code} onChange={(event) => setCode(event.target.value)} required />
      </label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button type="submit" className={buttonClassName}>Consultar convite</button>
    </form>
  );
}
