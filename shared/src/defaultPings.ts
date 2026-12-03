export type BuiltinSoundPreset =
  | 'missing'
  | 'on_my_way'
  | 'danger'
  | 'assist'
  | 'vision'
  | 'celebrate';

export type BuiltinIconId =
  | 'missing'
  | 'on_my_way'
  | 'danger'
  | 'assist'
  | 'vision'
  | 'celebrate';

export interface PingDefinition {
  id: string;
  label: string;
  shortLabel: string;
  color: string;
  builtinIcon?: BuiltinIconId;
  builtinSound?: BuiltinSoundPreset;
  /** Content hash (hex) of custom uploaded icon asset */
  customIconHash?: string;
  /** Content hash (hex) of custom uploaded audio asset */
  customSoundHash?: string;
  /** Local data URL preview (never sent inside every ping; synced via asset protocol) */
  customIconDataUrl?: string;
  customSoundDataUrl?: string;
  /** Whether this is a user-created custom ping */
  isCustom?: boolean;
}

export const DEFAULT_PINGS: PingDefinition[] = [
  {
    id: 'missing',
    label: '敌人不见了',
    shortLabel: '问号',
    color: '#F5C451',
    builtinIcon: 'missing',
    builtinSound: 'missing',
  },
  {
    id: 'on_my_way',
    label: '正在路上',
    shortLabel: '在路上',
    color: '#38BDF8',
    builtinIcon: 'on_my_way',
    builtinSound: 'on_my_way',
  },
  {
    id: 'danger',
    label: '撤退 / 危险',
    shortLabel: '危险',
    color: '#F43F5E',
    builtinIcon: 'danger',
    builtinSound: 'danger',
  },
  {
    id: 'assist',
    label: '请求协助',
    shortLabel: '协助',
    color: '#34D399',
    builtinIcon: 'assist',
    builtinSound: 'assist',
  },
  {
    id: 'vision',
    label: '注意视野',
    shortLabel: '视野',
    color: '#C084FC',
    builtinIcon: 'vision',
    builtinSound: 'vision',
  },
  {
    id: 'celebrate',
    label: '集合 / 干得漂亮',
    shortLabel: '集合',
    color: '#FB923C',
    builtinIcon: 'celebrate',
    builtinSound: 'celebrate',
  },
];

export const AVATAR_COLORS = [
  '#38BDF8',
  '#F5C451',
  '#34D399',
  '#F43F5E',
  '#C084FC',
  '#FB923C',
  '#2DD4BF',
  '#E879F9',
];
