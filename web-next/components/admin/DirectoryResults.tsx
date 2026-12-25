'use client';

import { useEffect, useState, type ReactNode } from 'react';
import styles from './DirectoryResults.module.css';

const PAGE_SIZE = 30;

export default function DirectoryResults<T>({ rows, children }: {
  rows: T[];
  children: (visibleRows: T[]) => ReactNode;
}) {
  const [pageIndex, setPageIndex] = useState(0);
  const lastPage = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
  const page = Math.min(pageIndex, lastPage);
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, rows.length);

  useEffect(() => {
    if (pageIndex > lastPage) setPageIndex(lastPage);
  }, [pageIndex, lastPage]);

  return (
    <>
      {lastPage > 0 && (
        <nav className={styles.controls} aria-label="Páginas de resultados">
          <span className="subtle" role="status">{start + 1} a {end} de {rows.length}</span>
          <button type="button" className="button secondary sm" disabled={page === 0}
            onClick={() => setPageIndex(page - 1)}>Anterior</button>
          <button type="button" className="button secondary sm" disabled={page === lastPage}
            onClick={() => setPageIndex(page + 1)}>Próxima</button>
        </nav>
      )}
      {children(rows.slice(start, end))}
    </>
  );
}
