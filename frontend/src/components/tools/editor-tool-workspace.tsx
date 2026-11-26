'use client';

import { EditorWorkspace } from '@/components/editors/editor-workspace';

/**
 * 统一编辑器工作区入口：收口原两套并存的编辑器路径，统一委托至 EditorWorkspace。
 */
export default function EditorToolWorkspace({
  id,
}: {
  id: 'blueprint-editor' | 'map-editor' | 'wave-editor';
  resourceId?: string;
  versionId?: string;
}) {
  const pageKind = id === 'blueprint-editor' ? 'schematic' : id === 'wave-editor' ? 'wave' : 'map';
  return <EditorWorkspace pageKind={pageKind} />;
}
