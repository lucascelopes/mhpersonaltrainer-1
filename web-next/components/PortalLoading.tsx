import BrandLockup from '@/components/BrandLockup';
import styles from './PortalLoading.module.css';

export default function PortalLoading({ message = 'Abrindo sua sessão…' }: { message?: string }) {
  return (
    <main className={styles.shell} role="status">
      <div className={styles.status}>
        <BrandLockup width={132} height={40} surface="light" />
        <p>{message}</p>
        <span className={styles.progress} aria-hidden="true" />
      </div>
    </main>
  );
}
