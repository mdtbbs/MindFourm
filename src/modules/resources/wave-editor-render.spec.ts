import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { spawnedAt, payloadRows, payloadValues } from '../../../frontend/src/components/forum/resources/workbench/wave-model';
import WaveEditor from '../../../frontend/src/components/forum/resources/workbench/wave-editor';

jest.mock('@/i18n/provider', () => {
  const { translate } = jest.requireActual('@/i18n') as { translate: (locale: string, key: string, values?: Record<string, string | number>) => string };
  return {
    useI18n: () => ({
      locale: 'zh-CN',
      t: (key: string, values?: Record<string, string | number>) => translate('zh-CN', key, values),
      setLocale: () => undefined,
    }),
  };
});

describe('WaveEditor contract', () => {
  it('matches the official zero-based wave interval and waves-per-unit scaling', () => {
    const group = { begin: 2, end: 10, spacing: 2, amount: 3, scaling: 1.5, max: 5 };
    expect(Array.from({ length: 12 }, (_, i) => spawnedAt(group, i+1))).toEqual([0,0,3,0,3,0,4,0,5,0,5,0]);
    expect(spawnedAt({ type: 'dagger' }, 1)).toBe(1);
    expect(spawnedAt({ amount: 2, max: 8, scaling: 0 }, 2)).toBe(8);
  });

  it('groups duplicate payloads and restores official unit arrays with a bounded count', () => {
    expect(payloadRows(['flare', 'flare', 'dagger'])).toEqual([{ type: 'flare', amount: 2 }, { type: 'dagger', amount: 1 }]);
    expect(payloadValues([{ type: 'flare', amount: 2 }])).toEqual(['flare', 'flare']);
    expect(payloadValues([{ type: 'flare', amount: 100000 }])).toHaveLength(100);
  });

  it('renders the primary wave controls and touch-sized actions', () => {
    const markup = renderToStaticMarkup(createElement(WaveEditor, {
      groups: [{
        type: 'dagger', begin: 1, end: 40, spacing: 2, amount: 3,
        max: 12, scaling: 1.5, shields: 10, shieldScaling: 2,
        spawn: -1, team: 2, effect: 'overdrive', payloads: ['flare'],
        items: { item: 'copper', amount: 10 },
      }],
      onGroupsChange: () => undefined,
      onOperation: () => undefined,
    }));

    expect(markup).toContain('波次编辑器');
    expect(markup).toContain('1 个波次组');
    expect(markup).toContain('单位');
    expect(markup).toContain('开始波次');
    expect(markup).toContain('结束波次');
    expect(markup).toContain('间隔');
    expect(markup).toContain('初始数量');
    expect(markup).toContain('数量上限');
    expect(markup).toContain('每增加一个单位所需波次');
    expect(markup).toContain('初始护盾');
    expect(markup).toContain('展开高级字段');
    expect(markup).toContain('min-h-11');
    expect(markup).toContain('复制');
    expect(markup).toContain('删除');
  });

  it('keeps all renderer-supported advanced wave fields in the editor contract', () => {
    const source = readFileSync(join(
      __dirname,
      '../../../frontend/src/components/forum/resources/workbench/wave-editor.tsx',
    ), 'utf8');

    for (const field of ['shieldScaling', 'spawn', 'team', 'effect', 'payloads', 'items']) {
      expect(source).toContain(field);
    }
    expect(source).toContain("t('editor.hideAdvanced')");
    expect(source).toContain("t('editor.payloads')");
    expect(source).toContain("t('editor.carriedItems')");
  });

  it('keeps the empty state actionable', () => {
    const markup = renderToStaticMarkup(createElement(WaveEditor, {
      groups: [],
      onGroupsChange: () => undefined,
      onOperation: () => undefined,
    }));

    expect(markup).toContain('当前地图没有波次组，可以直接添加');
    expect(markup).toContain('添加波次组');
  });
});
