import BrandLockup from '@/components/BrandLockup';
import styles from './PortalLoading.module.css';

export default function PortalLoading({ message = 'Preparando seu espaço.' }: { message?: string }) {
  return (
    <div className={styles.shell} role="status" aria-live="polite" aria-label={message}>
      <span className={styles.srOnly}>{message}</span>
      <aside className={styles.sidebar} aria-hidden="true">
        <BrandLockup width={136} height={40} surface="light" />
        <div className={styles.sidebarGroup}>
          <span className={`${styles.line} ${styles.sectionLine}`} />
          <span className={styles.line} />
          <span className={styles.line} />
          <span className={styles.line} />
          <span className={styles.line} />
        </div>
        <div className={styles.sidebarGroup}>
          <span className={`${styles.line} ${styles.sectionLine}`} />
          <span className={styles.line} />
          <span className={styles.line} />
          <span className={styles.line} />
        </div>
      </aside>
      <div className={styles.workspace} aria-hidden="true">
        <header className={styles.header}>
          <span className={styles.mobileBrand}>MH PERSONAL</span>
          <span className={`${styles.line} ${styles.breadcrumb}`} />
          <span className={`${styles.line} ${styles.account}`} />
        </header>
        <main className={styles.content}>
          <span className={`${styles.line} ${styles.heading}`} />
          <span className={`${styles.line} ${styles.subtitle}`} />
          <div className={styles.hero}>
            <span className={`${styles.line} ${styles.heroTitle}`} />
            <span className={`${styles.line} ${styles.heroText}`} />
            <span className={`${styles.line} ${styles.heroAction}`} />
          </div>
          <div className={styles.cards}>
            <span className={styles.card} />
            <span className={styles.card} />
            <span className={styles.card} />
          </div>
        </main>
      </div>
      <div className={styles.bottomNav} aria-hidden="true">
        <span /><span /><span /><span /><span />
      </div>
    </div>
  );
}
