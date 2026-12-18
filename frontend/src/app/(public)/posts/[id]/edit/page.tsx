import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PostEditForm from '@/components/forum/post-edit-form';
import { fetchApiData } from '@/lib/api/server-fetch';
import { extractIdFromHybridParam } from '@/lib/seo/hybrid-param';
import type { Post } from '@/types';

// Whether this page may be shown depends on who is asking, so it cannot be cached.
export const dynamic = 'force-dynamic';

async function fetchViewer(): Promise<{ id: number; role: string } | null> {
  const result = await fetchApiData<{ authenticated?: boolean; user?: { id: number; role: string } } | null>(
    '/api/auth/check',
    { init: { cache: 'no-store' }, forwardCookies: true, fallback: null },
  );
  return result?.authenticated && result.user ? result.user : null;
}

/**
 * Memoised per request: generateMetadata and the page body both need the post and
 * viewer, and React's cache() keeps that to one fetch of each.
 */
const loadEditPage = cache(async (idParam: string): Promise<{ post: Post | null; canEdit: boolean }> => {
  const postId = extractIdFromHybridParam(idParam) ?? parseInt(idParam);
  if (!Number.isFinite(postId)) return { post: null, canEdit: false };

  const [post, viewer] = await Promise.all([
    fetchApiData<Post | null>(`/api/posts/${postId}`, {
      init: { cache: 'no-store' },
      fallback: null,
      forwardCookies: true,
    }),
    fetchViewer(),
  ]);

  if (!post) return { post: null, canEdit: false };

  // 404 rather than 403 for a stranger: revealing "this post exists but is not yours"
  // is more than the visitor needs, and the API rejects the write regardless — this
  // check only decides whether the form is worth rendering.
  const isOwner = viewer?.id === post.user_id;
  const isStaff = viewer?.role === 'admin' || viewer?.role === 'moderator';
  return { post, canEdit: isOwner || isStaff };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { post, canEdit } = await loadEditPage(id);
  if (!post || !canEdit) {
    // Decided here as well as in the page body: a `notFound()` raised after a 200
    // shell has been flushed can no longer change the status, while metadata
    // resolution runs before the response is committed.
    notFound();
  }

  return {
    title: '编辑帖子',
    robots: { index: false, follow: false },
  };
}

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { post, canEdit } = await loadEditPage(id);
  if (!post || !canEdit) notFound();

  return <PostEditForm post={post} />;
}
