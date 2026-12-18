import Link from 'next/link';
import { Blocks, FileArchive, Map as MapIcon, Package, User } from 'lucide-react';
import type { Resource } from '@/types';
import { markdownToPlainExcerpt } from '@/lib/markdown/excerpt';
import { formatDate } from '@/lib/utils';
import { resourceKindLabelKey } from '@/lib/display-labels';
import { renderResourceFactValue, resourceCardFacts, resolveResourceCardPresentation, resourcePublicationDate } from '@/lib/resources/presentation';
import ResourceCardActions from './resource-card-actions';
import { translate, type Locale } from '@/i18n';
import { siteProfile } from '@/config/site-profile';

type Translate = (key: string, values?: Record<string, string | number>) => string;

function KindFacts({ resource, t }: { resource: Resource; t: Translate }) {
  const facts = resourceCardFacts(resource);
  if (!facts.length) return null;
  return <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
    {facts.map((fact) => <div key={fact.label} className="flex min-w-0 gap-1"><dt className="shrink-0 text-[var(--text-muted)]">{t(fact.label)}</dt><dd className="truncate font-medium">{renderResourceFactValue(t, fact)}</dd></div>)}
  </dl>;
}

export default function ResourceRow({ resource, locale = siteProfile.localization.defaultLocale }: { resource: Resource; locale?: Locale }) {
  const t: Translate = (key, values) => translate(locale, key, values);
  const summary = markdownToPlainExcerpt(resource.description || resource.content || '');
  const presentation = resolveResourceCardPresentation(resource.resource_kind);
  const isGallery = presentation === 'gallery';
  const isMap = resource.resource_kind === 'map';
  const isSchematic = resource.resource_kind === 'schematic';
  const resourceHref = `/resources/${resource.id}${resource.slug ? `-${resource.slug}` : ''}`;
  const PreviewIcon = isMap ? MapIcon : isSchematic ? FileArchive : resource.resource_kind === 'development_tool' ? Blocks : Package;
  const kindLabel = t(resourceKindLabelKey(resource.resource_kind));
  const previewKind = isMap ? t('cards.kindMap') : isSchematic ? t('cards.kindSchematic') : t('cards.kindResource');
  const viewLabel = t('cards.viewResource', { title: resource.title });
  const summaryText = summary || t('cards.noSummary');

  return <article data-theme-surface className="group min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] transition-[background-color,border-color] duration-[var(--motion-normal)] hover:border-[color-mix(in_srgb,var(--primary)_35%,var(--border))] hover:bg-[var(--bg-elevated)]">
    {isGallery ? <div className="relative aspect-[16/10] overflow-hidden bg-[var(--bg-elevated)]">
      <Link href={resourceHref} aria-label={viewLabel} className="block h-full">
        {resource.preview_url ? <img src={resource.preview_url} alt={t('cards.previewAlt', { title: resource.title })} loading="lazy" className="h-full w-full object-contain transition-[scale] duration-[var(--motion-normal)] group-hover:scale-[1.015] motion-reduce:scale-100" /> : <div className="flex h-full flex-col items-center justify-center gap-2 text-[var(--text-muted)]"><PreviewIcon className="h-9 w-9" aria-hidden /><span className="text-xs">{t('cards.noPreview', { kind: previewKind })}</span></div>}
      </Link>
      <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">{kindLabel}</span>
    </div> : <div className="flex min-w-0 items-start gap-4 border-b border-[var(--border)] p-4">
      <Link href={resourceHref} aria-label={viewLabel} className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius)] bg-[var(--bg-elevated)] text-[var(--primary-text)]">
        {resource.preview_url ? <img src={resource.preview_url} alt="" loading="lazy" className="h-full w-full object-cover transition-[scale] duration-[var(--motion-normal)] group-hover:scale-[1.015] motion-reduce:scale-100" /> : <PreviewIcon className="h-7 w-7" aria-hidden />}
      </Link>
      <div className="min-w-0 flex-1">
        <span className="text-xs text-[var(--text-muted)]">{kindLabel}</span>
        <Link href={resourceHref} className="mt-0.5 block truncate text-base font-semibold text-[var(--text)] group-hover:text-[var(--primary-text)]">{resource.title}</Link>
        <p className="mt-1 line-clamp-2 text-sm leading-5 text-[var(--text-secondary)]">{summaryText}</p>
      </div>
    </div>}
    <div className="p-4">
      {isGallery && <div className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0 flex-1"><Link href={resourceHref} className="block truncate text-base font-semibold text-[var(--text)] group-hover:text-[var(--primary-text)]">{resource.title}</Link><p className="mt-1 line-clamp-2 min-h-10 text-sm leading-5 text-[var(--text-secondary)]">{summaryText}</p></div><span className="shrink-0 text-xs text-[var(--text-muted)]">{translate(locale, 'resourceDetail.downloads', { count: resource.download_count.toLocaleString(locale) })}</span></div>}
      <KindFacts resource={resource} t={t} />
      {!isGallery && <div className="mt-3 flex items-center justify-between gap-3 text-xs text-[var(--text-muted)]"><span className="shrink-0">{translate(locale, 'resourceDetail.downloads', { count: resource.download_count.toLocaleString(locale) })}</span><span className="truncate">{resourceFileLabel(resource, t)}</span></div>}
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]"><Link href={`/users/${resource.user_id}`} className="inline-flex min-w-0 items-center gap-1.5 truncate hover:text-[var(--primary-text)]"><User className="h-3.5 w-3.5 shrink-0" />{resource.username || t('cards.unknownAuthor')}</Link><time dateTime={resourcePublicationDate(resource)} className="shrink-0">{formatDate(resourcePublicationDate(resource))}</time></div>
      <div className="mt-2 flex justify-end"><ResourceCardActions resourceId={resource.id} resourceHref={resourceHref} initialLiked={resource.is_liked} initialLikeCount={resource.like_count} commentCount={resource.comment_count} /></div>
    </div>
  </article>;
}

function resourceFileLabel(resource: Resource, t: Translate): string {
  const version = resource.versions?.[0]?.version || resource.version;
  return version ? t('cards.versionLabel', { version }) : resource.file_name || resource.resource_type;
}
