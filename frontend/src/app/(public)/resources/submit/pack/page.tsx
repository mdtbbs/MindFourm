import Link from 'next/link';
import { ArrowLeft, Package } from 'lucide-react';
import ResourceSubmitForm from '@/components/forum/resource-submit-form';
import { getRequestLocale } from '@/i18n/server';
import { translate } from '@/i18n';

export default async function SubmitPackPage() {
  const locale = await getRequestLocale();
  const t = (key: string) => translate(locale, `resourceSubmit.${key}`);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <Link href="/resources?resource_kind=pack" className="mb-5 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--primary-text)]">
        <ArrowLeft className="h-4 w-4" />
        {t('backToPacks')}
      </Link>
      <div className="mb-6 flex items-start gap-3">
        <Package className="mt-1 h-6 w-6 shrink-0 text-[var(--primary-text)]" />
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">{t('packSubmit')}</h1>
          <p className="mt-2 text-sm text-[var(--text-muted)]">{t('packPageDescription')}</p>
        </div>
      </div>
      <ResourceSubmitForm initialResourceKind="pack" lockResourceKind />
    </div>
  );
}
