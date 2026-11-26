import type { EditorContentCatalog, EditorContentEntry } from './editor-api';

/**
 * 内置 Mindustry 原版标准内容目录（用于浏览器本地引擎模式，无需等待后端 Java Renderer）
 */
const BUILTIN_BLOCKS: EditorContentEntry[] = [
  // 物流
  { internal_name: 'conveyor', display_name: '传送带', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: true, color: '#9aa4b2' },
  { internal_name: 'titanium-conveyor', display_name: '钛传送带', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: true, color: '#6ea8fe' },
  { internal_name: 'plastanium-conveyor', display_name: '塑钢传送带', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: true, color: '#9fd96c' },
  { internal_name: 'junction', display_name: '交叉器', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, color: '#8f98a8' },
  { internal_name: 'router', display_name: '路由器', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, color: '#7f8896' },
  { internal_name: 'distributor', display_name: '分配器', icon: null, size: 2, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, color: '#788292' },
  { internal_name: 'sorter', display_name: '分类器', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, has_config: true, config_types: [{ type: 'content', content_type: 'item' }], color: '#a5b0c0' },
  { internal_name: 'inverted-sorter', display_name: '反向分类器', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, has_config: true, config_types: [{ type: 'content', content_type: 'item' }], color: '#94a3b8' },
  { internal_name: 'overflow-gate', display_name: '溢流门', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, color: '#8b95a5' },
  { internal_name: 'underflow-gate', display_name: '反向溢流门', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, color: '#838d9e' },
  { internal_name: 'bridge-conveyor', display_name: '传送桥', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, has_config: true, config_types: [{ type: 'point' }], color: '#9ea8b8' },
  { internal_name: 'unloader', display_name: '装卸器', icon: null, size: 1, size_offset: 0, category: 'distribution', category_name: '物流', placeable: true, rotatable: false, has_config: true, config_types: [{ type: 'content', content_type: 'item' }], color: '#b0b8c5' },
  { internal_name: 'container', display_name: '中型仓库', icon: null, size: 2, size_offset: 0, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#b59461' },
  { internal_name: 'vault', display_name: '大型仓库', icon: null, size: 3, size_offset: -1, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#c4a168' },

  // 液体
  { internal_name: 'conduit', display_name: '导管', icon: null, size: 1, size_offset: 0, category: 'liquid', category_name: '液体', placeable: true, rotatable: true, color: '#59a6e8' },
  { internal_name: 'pulse-conduit', display_name: '脉冲导管', icon: null, size: 1, size_offset: 0, category: 'liquid', category_name: '液体', placeable: true, rotatable: true, color: '#3b82f6' },
  { internal_name: 'liquid-router', display_name: '液体路由器', icon: null, size: 1, size_offset: 0, category: 'liquid', category_name: '液体', placeable: true, rotatable: false, color: '#4f9be0' },
  { internal_name: 'liquid-junction', display_name: '液体交叉器', icon: null, size: 1, size_offset: 0, category: 'liquid', category_name: '液体', placeable: true, rotatable: false, color: '#60a5fa' },
  { internal_name: 'liquid-tank', display_name: '储液罐', icon: null, size: 3, size_offset: -1, category: 'liquid', category_name: '液体', placeable: true, rotatable: false, color: '#38bdf8' },
  { internal_name: 'mechanical-pump', display_name: '机械泵', icon: null, size: 1, size_offset: 0, category: 'liquid', category_name: '液体', placeable: true, rotatable: false, color: '#64b5f6' },

  // 电力
  { internal_name: 'power-node', display_name: '电力节点', icon: null, size: 1, size_offset: 0, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#fbbf24' },
  { internal_name: 'power-node-large', display_name: '大型电力节点', icon: null, size: 2, size_offset: 0, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#f59e0b' },
  { internal_name: 'battery', display_name: '电池', icon: null, size: 1, size_offset: 0, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#eab308' },
  { internal_name: 'battery-large', display_name: '大型电池', icon: null, size: 3, size_offset: -1, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#d97706' },
  { internal_name: 'solar-panel', display_name: '太阳能板', icon: null, size: 1, size_offset: 0, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#3b6ea5' },
  { internal_name: 'steam-generator', display_name: '蒸汽发电机', icon: null, size: 2, size_offset: 0, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#f97316' },
  { internal_name: 'rtg-generator', display_name: 'RTG 发电机', icon: null, size: 2, size_offset: 0, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#ec4899' },
  { internal_name: 'thorium-reactor', display_name: '钍反应堆', icon: null, size: 3, size_offset: -1, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#db2777' },
  { internal_name: 'impact-reactor', display_name: '冲击反应堆', icon: null, size: 4, size_offset: -1, category: 'power', category_name: '电力', placeable: true, rotatable: false, color: '#f43f5e' },

  // 钻头与生产
  { internal_name: 'mechanical-drill', display_name: '机械钻头', icon: null, size: 2, size_offset: 0, category: 'production', category_name: '生产', placeable: true, rotatable: false, color: '#a8a29e' },
  { internal_name: 'pneumatic-drill', display_name: '气动钻头', icon: null, size: 2, size_offset: 0, category: 'production', category_name: '生产', placeable: true, rotatable: false, color: '#78716c' },
  { internal_name: 'laser-drill', display_name: '激光钻头', icon: null, size: 3, size_offset: -1, category: 'production', category_name: '生产', placeable: true, rotatable: false, color: '#fb923c' },
  { internal_name: 'blast-drill', display_name: '爆破钻头', icon: null, size: 4, size_offset: -1, category: 'production', category_name: '生产', placeable: true, rotatable: false, color: '#ef4444' },
  { internal_name: 'graphite-press', display_name: '石墨压缩机', icon: null, size: 2, size_offset: 0, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#64748b' },
  { internal_name: 'silicon-smelter', display_name: '硅冶炼厂', icon: null, size: 2, size_offset: 0, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#475569' },
  { internal_name: 'silicon-crucible', display_name: '硅坩埚', icon: null, size: 3, size_offset: -1, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#334155' },
  { internal_name: 'kiln', display_name: '窑炉', icon: null, size: 2, size_offset: 0, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#b45309' },
  { internal_name: 'plastanium-compressor', display_name: '塑钢压缩机', icon: null, size: 2, size_offset: 0, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#65a30d' },
  { internal_name: 'phase-weaver', display_name: '相织布机', icon: null, size: 2, size_offset: 0, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#e2a35b' },
  { internal_name: 'surge-smelter', display_name: '巨浪合金熔炉', icon: null, size: 3, size_offset: -1, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#facc15' },
  { internal_name: 'cryofluid-mixer', display_name: '冷冻液混合机', icon: null, size: 2, size_offset: 0, category: 'crafting', category_name: '工厂', placeable: true, rotatable: false, color: '#22d3ee' },

  // 防御与炮台
  { internal_name: 'copper-wall', display_name: '铜墙', icon: null, size: 1, size_offset: 0, category: 'defense', category_name: '防御', placeable: true, rotatable: false, color: '#c87d55' },
  { internal_name: 'copper-wall-large', display_name: '大型铜墙', icon: null, size: 2, size_offset: 0, category: 'defense', category_name: '防御', placeable: true, rotatable: false, color: '#b86d45' },
  { internal_name: 'titanium-wall-large', display_name: '大型钛墙', icon: null, size: 2, size_offset: 0, category: 'defense', category_name: '防御', placeable: true, rotatable: false, color: '#5c9ce6' },
  { internal_name: 'plastanium-wall-large', display_name: '大型塑钢墙', icon: null, size: 2, size_offset: 0, category: 'defense', category_name: '防御', placeable: true, rotatable: false, color: '#84cc16' },
  { internal_name: 'surge-wall-large', display_name: '大型合金墙', icon: null, size: 2, size_offset: 0, category: 'defense', category_name: '防御', placeable: true, rotatable: false, color: '#eab308' },
  { internal_name: 'duo', display_name: '双管炮', icon: null, size: 1, size_offset: 0, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#d97706' },
  { internal_name: 'scatter', display_name: '防空炮', icon: null, size: 2, size_offset: 0, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#9ca3af' },
  { internal_name: 'salvo', display_name: '齐射炮', icon: null, size: 2, size_offset: 0, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#ea580c' },
  { internal_name: 'ripple', display_name: '浪涌迫击炮', icon: null, size: 3, size_offset: -1, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#c2410c' },
  { internal_name: 'cyclone', display_name: '气旋', icon: null, size: 3, size_offset: -1, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#dc2626' },
  { internal_name: 'spectre', display_name: '幽灵', icon: null, size: 4, size_offset: -1, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#b91c1c' },
  { internal_name: 'meltdown', display_name: '熔毁', icon: null, size: 4, size_offset: -1, category: 'turret', category_name: '炮台', placeable: true, rotatable: false, color: '#e11d48' },

  // 逻辑与辅助
  { internal_name: 'micro-processor', display_name: '微处理器', icon: null, size: 1, size_offset: 0, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, logic: true, color: '#8b5cf6' },
  { internal_name: 'logic-processor', display_name: '逻辑处理器', icon: null, size: 2, size_offset: 0, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, logic: true, color: '#7c3aed' },
  { internal_name: 'hyper-processor', display_name: '超核处理器', icon: null, size: 3, size_offset: -1, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, logic: true, color: '#6d28d9' },
  { internal_name: 'message', display_name: '信息板', icon: null, size: 1, size_offset: 0, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, has_config: true, config_types: [{ type: 'text' }], color: '#a78bfa' },
  { internal_name: 'switch', display_name: '开关', icon: null, size: 1, size_offset: 0, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, has_config: true, config_types: [{ type: 'boolean' }], color: '#c084fc' },
  { internal_name: 'memory-cell', display_name: '内存单元', icon: null, size: 1, size_offset: 0, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, color: '#9333ea' },
  { internal_name: 'logic-display', display_name: '逻辑显示屏', icon: null, size: 3, size_offset: -1, category: 'logic', category_name: '逻辑', placeable: true, rotatable: false, color: '#4c1d95' },
  { internal_name: 'mender', display_name: '修复器', icon: null, size: 1, size_offset: 0, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#4ade80' },
  { internal_name: 'mend-projector', display_name: '修复投影', icon: null, size: 2, size_offset: 0, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#22c55e' },
  { internal_name: 'overdrive-projector', display_name: '超速投影', icon: null, size: 2, size_offset: 0, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#facc15' },
  { internal_name: 'overdrive-dome', display_name: '超速穹顶', icon: null, size: 3, size_offset: -1, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#fde047' },
  { internal_name: 'force-projector', display_name: '力场投影', icon: null, size: 3, size_offset: -1, category: 'effect', category_name: '效果', placeable: true, rotatable: false, color: '#38bdf8' },

  // 核心与刷怪点（地图对象）
  { internal_name: 'core-shard', display_name: '核心：碎片', icon: null, size: 3, size_offset: -1, category: 'effect', category_name: '核心', placeable: true, core: true, color: '#fbbf24' },
  { internal_name: 'core-foundation', display_name: '核心：基座', icon: null, size: 4, size_offset: -1, category: 'effect', category_name: '核心', placeable: true, core: true, color: '#f59e0b' },
  { internal_name: 'core-nucleus', display_name: '核心：核', icon: null, size: 5, size_offset: -2, category: 'effect', category_name: '核心', placeable: true, core: true, color: '#d97706' },
  { internal_name: 'spawn', display_name: '出兵点', icon: null, size: 1, size_offset: 0, category: 'effect', category_name: '地图', placeable: false, spawn: true, overlay: true, color: '#ef4444' },

  // 地形地板与矿脉覆盖层
  { internal_name: 'stone', display_name: '石头', icon: null, floor: true, color: '#52525b' },
  { internal_name: 'basalt', display_name: '玄武岩', icon: null, floor: true, color: '#3f3f46' },
  { internal_name: 'sand-floor', display_name: '沙地', icon: null, floor: true, color: '#d6b984' },
  { internal_name: 'darksand', display_name: '黑沙', icon: null, floor: true, color: '#5c5346' },
  { internal_name: 'grass', display_name: '草地', icon: null, floor: true, color: '#4d7c4f' },
  { internal_name: 'snow', display_name: '雪地', icon: null, floor: true, color: '#cbd5e1' },
  { internal_name: 'ice', display_name: '冰面', icon: null, floor: true, color: '#93c5fd' },
  { internal_name: 'water', display_name: '浅水', icon: null, floor: true, liquid_floor: true, color: '#3b82f6' },
  { internal_name: 'deep-water', display_name: '深水', icon: null, floor: true, liquid_floor: true, color: '#1d4ed8' },
  { internal_name: 'slag', display_name: '矿渣', icon: null, floor: true, liquid_floor: true, color: '#f97316' },
  { internal_name: 'ore-copper', display_name: '铜矿', icon: null, overlay: true, ore: true, color: '#d97742' },
  { internal_name: 'ore-lead', display_name: '铅矿', icon: null, overlay: true, ore: true, color: '#8b7fa8' },
  { internal_name: 'ore-coal', display_name: '煤矿', icon: null, overlay: true, ore: true, color: '#27272a' },
  { internal_name: 'ore-titanium', display_name: '钛矿', icon: null, overlay: true, ore: true, color: '#60a5fa' },
  { internal_name: 'ore-thorium', display_name: '钍矿', icon: null, overlay: true, ore: true, color: '#f472b6' },
  { internal_name: 'ore-scrap', display_name: '废料矿', icon: null, overlay: true, ore: true, color: '#9ca3af' },
];

const BUILTIN_ITEMS: EditorContentEntry[] = [
  { internal_name: 'copper', display_name: '铜', icon: null, color: '#d99d73' },
  { internal_name: 'lead', display_name: '铅', icon: null, color: '#8c7fa9' },
  { internal_name: 'metaglass', display_name: '钢化玻璃', icon: null, color: '#ebeef5' },
  { internal_name: 'graphite', display_name: '石墨', icon: null, color: '#b2c6d2' },
  { internal_name: 'sand', display_name: '沙', icon: null, color: '#f7cba4' },
  { internal_name: 'coal', display_name: '煤', icon: null, color: '#272727' },
  { internal_name: 'titanium', display_name: '钛', icon: null, color: '#8da1e3' },
  { internal_name: 'thorium', display_name: '钍', icon: null, color: '#f9a3c7' },
  { internal_name: 'scrap', display_name: '废料', icon: null, color: '#777777' },
  { internal_name: 'silicon', display_name: '硅', icon: null, color: '#53565c' },
  { internal_name: 'plastanium', display_name: '塑钢', icon: null, color: '#cbd97f' },
  { internal_name: 'phase-fabric', display_name: '相织布', icon: null, color: '#f4ba6e' },
  { internal_name: 'surge-alloy', display_name: '巨浪合金', icon: null, color: '#f3e979' },
  { internal_name: 'spore-pod', display_name: '孢子荚', icon: null, color: '#7457ce' },
  { internal_name: 'blast-compound', display_name: '爆炸混合物', icon: null, color: '#ff795e' },
  { internal_name: 'pyratite', display_name: '硫化物', icon: null, color: '#ffaa5f' },
];

const BUILTIN_LIQUIDS: EditorContentEntry[] = [
  { internal_name: 'water', display_name: '水', icon: null, color: '#596ab8' },
  { internal_name: 'slag', display_name: '矿渣', icon: null, color: '#ffa166' },
  { internal_name: 'oil', display_name: '石油', icon: null, color: '#313131' },
  { internal_name: 'cryofluid', display_name: '冷冻液', icon: null, color: '#6ecdec' },
];

const BUILTIN_UNITS: EditorContentEntry[] = [
  { internal_name: 'dagger', display_name: '尖刀', icon: null },
  { internal_name: 'mace', display_name: '钉锤', icon: null },
  { internal_name: 'fortress', display_name: '堡垒', icon: null },
  { internal_name: 'scepter', display_name: '权杖', icon: null },
  { internal_name: 'reign', display_name: '统治', icon: null },
  { internal_name: 'nova', display_name: '新星', icon: null },
  { internal_name: 'pulsar', display_name: '脉冲', icon: null },
  { internal_name: 'quasar', display_name: '耀星', icon: null },
  { internal_name: 'vela', display_name: '灾星', icon: null },
  { internal_name: 'corvus', display_name: '死星', icon: null },
  { internal_name: 'crawler', display_name: '爬虫', icon: null },
  { internal_name: 'atrax', display_name: '毒蛛', icon: null },
  { internal_name: 'spiroct', display_name: '血蛭', icon: null },
  { internal_name: 'arkyid', display_name: '魔蛛', icon: null },
  { internal_name: 'toxopid', display_name: '天蝎', icon: null },
  { internal_name: 'flare', display_name: '星辉', icon: null },
  { internal_name: 'horizon', display_name: '天垠', icon: null },
  { internal_name: 'zenith', display_name: '苍穹', icon: null },
  { internal_name: 'antumbra', display_name: '月食', icon: null },
  { internal_name: 'eclipse', display_name: '日食', icon: null },
  { internal_name: 'mono', display_name: '独影', icon: null },
  { internal_name: 'poly', display_name: '幻型', icon: null },
  { internal_name: 'mega', display_name: '巨像', icon: null },
  { internal_name: 'quad', display_name: '雷霆', icon: null },
  { internal_name: 'oct', display_name: '要塞', icon: null },
];

const BUILTIN_STATUSES: EditorContentEntry[] = [
  { internal_name: 'none', display_name: '无状态', icon: null },
  { internal_name: 'burning', display_name: '燃烧', icon: null },
  { internal_name: 'freezing', display_name: '冰冻', icon: null },
  { internal_name: 'overdrive', display_name: '超速', icon: null },
  { internal_name: 'overclock', display_name: '超频', icon: null },
  { internal_name: 'shielded', display_name: '护盾', icon: null },
  { internal_name: 'boss', display_name: '首领 (Boss)', icon: null },
];

const BUILTIN_TEAMS: EditorContentEntry[] = [
  { internal_name: 'sharded', display_name: '黄队 (Sharded)', icon: null, id: 1, color: '#ffd37f' },
  { internal_name: 'crux', display_name: '红队 (Crux)', icon: null, id: 2, color: '#f25555' },
  { internal_name: 'malis', display_name: '紫队 (Malis)', icon: null, id: 3, color: '#a27ce5' },
  { internal_name: 'green', display_name: '绿队 (Green)', icon: null, id: 4, color: '#54d67d' },
  { internal_name: 'blue', display_name: '蓝队 (Blue)', icon: null, id: 5, color: '#6c87fd' },
  { internal_name: 'derelict', display_name: '废墟 (Derelict)', icon: null, id: 0, color: '#6b7280' },
];

export function getBuiltinEditorCatalog(): EditorContentCatalog {
  return {
    blocks: BUILTIN_BLOCKS,
    items: BUILTIN_ITEMS,
    liquids: BUILTIN_LIQUIDS,
    units: BUILTIN_UNITS,
    statuses: BUILTIN_STATUSES,
    teams: BUILTIN_TEAMS,
    rule_defaults: {
      waveSpacing: 7200,
      buildCostMultiplier: 1,
      unitDamageMultiplier: 1,
      blockHealthMultiplier: 1,
      infiniteResources: false,
      pvp: false,
      attackMode: false,
    },
  };
}
