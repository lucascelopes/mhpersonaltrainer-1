'use client';

import { useEffect, useRef } from 'react';
import ProfileInfoEditor from './ProfileInfoEditor';
import styles from './ProfileEditBottomSheet.module.css';

type ProfileEditBottomSheetProps = {
  open: boolean;
  onClose: () => void;
};

export default function ProfileEditBottomSheet({ open, onClose }: ProfileEditBottomSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const panel = dialog.current;
    if (!panel.open) panel.showModal();
    const body = document.body;
    const originalOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      panel.close();
      body.style.overflow = originalOverflow;
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialog}
      className={styles.panel}
      aria-labelledby="profile-edit-sheet-title"
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
          event.currentTarget.close();
        }
      }}
    >
      <div className={styles.header}>
        <h3 id="profile-edit-sheet-title">Editar perfil profissional</h3>
        <form method="dialog"><button type="submit" className="button secondary sm">Fechar</button></form>
      </div>
      <div className={styles.body}>
        <ProfileInfoEditor includeProfessionalFields initialTab="professional" variant="plain" />
      </div>
    </dialog>
  );
}
