'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { Resource } from '@/types';
import ResourceEditForm from '@/components/forum/resource-edit-form';
import { useI18n } from '@/i18n/provider';

export default function ResourceEditPageContent({ resource }: { resource: Resource }) {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <nav className="mb-6">
        <Link href={`/resources/${resource.id}`} className="inline-flex items-center gap-1 text-sm text-[var(--text-muted)] hover:text-[var(--primary-text)]">
          <ArrowLeft className="h-4 w-4" />
          {t('resourceEdit.pageBack')}
        </Link>
      </nav>
      <h1 className="mb-2 text-2xl font-bold text-[var(--text)]">{t('resourceEdit.pageTitle')}</h1>
      <p className="mb-6 text-sm text-[var(--text-muted)]">{t('resourceEdit.pageDescription')}</p>
      {resource.resource_kind === 'pack' ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4">
          <div>
            <p className="text-sm font-semibold text-[var(--text)]">{t('packItems.title')}</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">{t('packItems.manageWorkbenchHint')}</p>
          </div>
          <Link href={`/resources/${encodeURIComponent(resource.public_id || String(resource.id))}/workbench`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft)]">
            {t('packItems.manageWorkbench')}
          </Link>
        </div>
      ) : null}
      <ResourceEditForm resource={resource} />
    </div>
  );
}
