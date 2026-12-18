import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { translate } from '../frontend/src/i18n';
import {
  GROUP_LABEL_KEYS,
  MAP_METADATA_FIELDS,
  SCHEMATIC_METADATA_FIELDS,
  STATUS_LABEL_KEYS,
  SUMMARY_FIELD_LABEL_KEYS,
} from '../frontend/src/lib/resources/version-change-summary-keys';

const locales: Array<'en' | 'ru' | 'ja' | 'zh-CN'> = ['en', 'ru', 'ja', 'zh-CN'];
const sharedUiKeys = [
  'navigation.siteNavigation',
  'navigation.profile',
  'navigation.admin',
  'navigation.logout',
  'navigation.register',
  'navigation.login',
  'replyEditor.loading',
  'resourceComments.fullDiscussion',
];

describe('frontend translation catalogs', () => {
  it.each(locales)('%s resolves shared navigation and loading labels', (locale) => {
    for (const key of sharedUiKeys) expect(translate(locale, key)).not.toBe(key);
  });

  it('uses Chinese copy for the MDTBBS account menu', () => {
    expect(translate('zh-CN', 'navigation.profile')).toBe('个人主页');
    expect(translate('zh-CN', 'navigation.admin')).toBe('管理后台');
    expect(translate('zh-CN', 'navigation.logout')).toBe('退出登录');
    expect(translate('zh-CN', 'navigation.login')).toBe('登录');
    expect(translate('zh-CN', 'navigation.register')).toBe('注册');
  });

  it.each(locales)('%s keeps the version pair in the {to} … {from} order', (locale) => {
    // The newer version leads in every locale. The order is asserted on the
    // catalog itself, since a deleted key silently falls back to English and
    // would keep a translate()-only assertion green. This guards catalog wording
    // only: a call site that swaps from/to stays green here, so the component
    // spec also pins the from/to argument mapping.
    const catalog = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../frontend/src/i18n/locales/${locale}/resources.json`), 'utf8'));
    const template: unknown = catalog.resourceChangeSummary?.range;
    expect(typeof template).toBe('string');
    const text = String(template);
    expect(text).toContain('{to}');
    expect(text).toContain('{from}');
    expect(text.indexOf('{to}')).toBeLessThan(text.indexOf('{from}'));
    const rendered = translate(locale, 'resourceChangeSummary.range', { from: 'OLD-VERSION', to: 'NEW-VERSION' });
    expect(rendered).toContain('NEW-VERSION');
    expect(rendered).toContain('OLD-VERSION');
    expect(rendered.indexOf('NEW-VERSION')).toBeLessThan(rendered.indexOf('OLD-VERSION'));
  });

  it.each(locales)('%s defines every dynamic resourceChangeSummary key', (locale) => {
    // `groups.${…}` and `fields.${labelKey}` are assembled at runtime, so the
    // literal t() scan above cannot see them. Read the catalog directly instead
    // of relying on translate(), which falls back to English for a missing locale.
    const catalog = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../frontend/src/i18n/locales/${locale}/resources.json`), 'utf8'));
    const summary = catalog.resourceChangeSummary;
    const groupKeys = [...new Set(Object.values(GROUP_LABEL_KEYS))].sort();
    const fieldKeys = [...new Set(SUMMARY_FIELD_LABEL_KEYS)].sort();
    expect(groupKeys).toHaveLength(15);
    expect(fieldKeys).toHaveLength(14);
    expect(Object.keys(summary.groups).sort()).toEqual(groupKeys);
    expect(Object.keys(summary.fields).sort()).toEqual(fieldKeys);
    for (const key of groupKeys) {
      expect(typeof summary.groups[key]).toBe('string');
      expect(summary.groups[key].length).toBeGreaterThan(0);
    }
    for (const key of fieldKeys) {
      expect(typeof summary.fields[key]).toBe('string');
      expect(summary.fields[key].length).toBeGreaterThan(0);
    }
    for (const field of [...Object.values(SCHEMATIC_METADATA_FIELDS), ...Object.values(MAP_METADATA_FIELDS)]) {
      expect(fieldKeys).toContain(field);
    }
    for (const key of Object.values(STATUS_LABEL_KEYS)) {
      const value = key.split('.').reduce<unknown>((node, part) => node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined, catalog);
      expect(typeof value).toBe('string');
      expect(String(value).length).toBeGreaterThan(0);
      expect(translate(locale, key)).not.toBe(key);
    }
  });

  it('resolves every literal translation key used by the frontend in Simplified Chinese', () => {
    const sourceRoot = path.resolve(__dirname, '../frontend/src');
    const files: string[] = [];
    const collectFiles = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) collectFiles(file);
        else if (/\.(ts|tsx)$/.test(file)) files.push(file);
      }
    };
    collectFiles(sourceRoot);

    const keys = new Set<string>();
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      const namespace = source.match(/const\s+t\s*=\s*\(key[^)]*\)\s*=>\s*translate\(locale,\s*`([^$`]+)\$\{key\}`/)?.[1];
      const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node)) {
          const name = ts.isIdentifier(node.expression)
            ? node.expression.text
            : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : '';
          const argument = node.arguments[0];
          if ((name === 't' || name === 'translate') && argument && (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument))) {
            let key = argument.text;
            if (name === 't' && namespace && !key.startsWith(namespace)) key = `${namespace}${key}`;
            keys.add(key);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(parsed);
    }

    const missing = [...keys].filter((key) => translate('zh-CN', key) === key);
    expect(keys.size).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it('translates every shared resource kind in navigation and filters', () => {
    const kinds = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../src/common/resource-kinds.json'), 'utf8')) as Array<{ value: string }>;
    expect(kinds.length).toBeGreaterThan(0);
    for (const { value: kind } of kinds) {
      expect(translate('zh-CN', `resources.kinds.${kind}`)).not.toBe(`resources.kinds.${kind}`);
      expect(translate('zh-CN', `resourceList.resourceKind.${kind}`)).not.toBe(`resourceList.resourceKind.${kind}`);
    }
  });

  it.each(locales)('%s translates every stable multiplayer join error code', (locale) => {
    // `localizeV1Error` falls back to the server message, so a missing catalog
    // entry silently shows English prose in the join flow.
    const codes = [
      'TOKEN_INVALID', 'SCOPE_REQUIRED', 'INSUFFICIENT_SCOPE', 'USER_BLOCKED', 'FRIEND_REQUIRED',
      'PRIVACY_DENIED', 'CLIENT_CAPABILITY_NOT_APPROVED', 'PRESENCE_CONNECTION_NOT_FOUND',
      'ACTIVITY_INVALID', 'SESSION_NOT_FOUND', 'SESSION_EXPIRED', 'SESSION_CLOSED', 'SESSION_FULL',
      'SESSION_NOT_JOINABLE', 'SESSION_PERMISSION_DENIED', 'PEER_NOT_FOUND', 'PEER_EXPIRED',
      'PEER_RESUME_INVALID', 'CANDIDATE_INVALID', 'CANDIDATE_LIMIT_REACHED', 'INVITE_NOT_FOUND',
      'INVITE_EXPIRED', 'INVITE_ALREADY_ACCEPTED', 'JOIN_REQUEST_REQUIRED', 'JOIN_REQUEST_EXPIRED',
      'JOIN_INTENT_INVALID', 'JOIN_INTENT_CLIENT_MISMATCH', 'JOIN_INTENT_EXPIRED', 'JOIN_INTENT_CONSUMED',
      'JOIN_INTENT_RECOVERY_EXPIRED', 'JOIN_INTENT_RECOVERY_UNAVAILABLE', 'RELAY_UNAVAILABLE',
      'RELAY_LIMIT_REACHED', 'RATE_LIMITED', 'PRESENCE_UNAVAILABLE',
    ];

    for (const code of codes) expect(translate(locale, `errors.${code}`)).not.toBe(`errors.${code}`);
  });
});
