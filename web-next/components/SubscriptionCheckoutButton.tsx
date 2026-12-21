'use client';

import { useRef, useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { getFirebaseAuth } from '@/lib/services/firebase';
import { openSubscriptionCheckout } from '@/lib/services/payments';

export default function SubscriptionCheckoutButton({ plan, name }: { plan: string; name: string }) {
  const opening = useRef(false);
  const [pending, setPending] = useState<'checkout' | 'email' | null>(null);
  const [error, setError] = useState('');
  const [needsVerification, setNeedsVerification] = useState(false);
  const [sent, setSent] = useState(false);

  async function open() {
    if (opening.current) return;
    opening.current = true;
    setPending('checkout');
    setError('');
    try {
      const account = getFirebaseAuth().currentUser;
      if (account && !account.emailVerified) {
        await account.reload();
        if (!account.emailVerified) {
          setNeedsVerification(true);
          return;
        }
        await account.getIdToken(true);
      }
      setNeedsVerification(false);
      window.location.assign(await openSubscriptionCheckout(plan));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Não foi possível abrir o pagamento.');
    } finally {
      opening.current = false;
      setPending(null);
    }
  }

  async function sendVerification() {
    const account = getFirebaseAuth().currentUser;
    if (!account || opening.current) return;
    opening.current = true;
    setPending('email');
    setError('');
    try {
      await sendEmailVerification(account);
      setSent(true);
    } catch {
      setError('Não foi possível enviar a confirmação por e-mail. Tente novamente em instantes.');
    } finally {
      opening.current = false;
      setPending(null);
    }
  }

  return (
    <>
      <button className="button primary" type="button" onClick={() => void open()} disabled={pending !== null}>
        {pending === 'checkout' ? 'Abrindo pagamento…' : `Assinar ${name}`}
      </button>
      {needsVerification && (
        <>
          <p role="status">{sent ? 'E-mail enviado. Abra o link de confirmação e volte para assinar.' : 'Confirme seu e-mail para assinar.'}</p>
          {!sent && <button className="button secondary" type="button" onClick={() => void sendVerification()} disabled={pending !== null}>
            {pending === 'email' ? 'Enviando…' : 'Enviar e-mail de confirmação'}
          </button>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
