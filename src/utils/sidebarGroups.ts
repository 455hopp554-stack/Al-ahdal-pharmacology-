import type { AppView } from '../types/pharmacology';

export type SidebarGroupId = 'encyclopedia' | 'scientific' | 'sales' | 'admin';

export interface SidebarGroupDefinition {
  id: SidebarGroupId;
  label: string;
  itemIds: AppView[];
}

export const SIDEBAR_HOME_ID: AppView = 'home';

/**
 * Authoritative grouped structure for the main sidebar navigation.
 * Keeps every existing AppView ID untouched while organizing them into
 * the four requested manually collapsible sections.
 */
export const SIDEBAR_GROUPS: SidebarGroupDefinition[] = [
  {
    id: 'encyclopedia',
    label: 'الموسوعة الدوائية',
    itemIds: [
      'general-pharmacology',
      'categories',
      'drugs',
      'companies',
      'pregnancy-drugs',
      'pediatric-drugs',
      'alternatives',
      'compare',
    ],
  },
  {
    id: 'scientific',
    label: 'الأدوات العلمية',
    itemIds: ['interactions', 'antidotes', 'medical-abbreviations', 'references', 'notes', 'favorites'],
  },
  {
    id: 'sales',
    label: 'المبيعات والكاشير',
    itemIds: ['emergency-pos', 'emergency-sales-log'],
  },
  {
    id: 'admin',
    label: 'الإدارة والإعدادات',
    itemIds: ['expiry', 'dashboard', 'history', 'backup', 'settings'],
  },
];

export type SidebarExpandedState = Record<SidebarGroupId, boolean>;

/**
 * All four sidebar groups start CLOSED on every new session.
 */
export function createInitialSidebarExpandedState(): SidebarExpandedState {
  return {
    encyclopedia: false,
    scientific: false,
    sales: false,
    admin: false,
  };
}

/**
 * Toggles ONLY the clicked group without affecting any other group's state.
 */
export function toggleSidebarGroup(
  prev: SidebarExpandedState,
  groupId: SidebarGroupId
): SidebarExpandedState {
  return {
    ...prev,
    [groupId]: !prev[groupId],
  };
}

/**
 * Guarantees any extra nav item that exists in the app but wasn't explicitly
 * listed in SIDEBAR_GROUPS is preserved under الإدارة والإعدادات rather than dropped.
 */
export function resolveSidebarGroupItemIds<T extends { id: AppView }>(
  items: T[]
): Array<{ group: SidebarGroupDefinition; items: T[] }> {
  const itemMap = new Map<AppView, T>();
  for (const item of items) {
    itemMap.set(item.id, item);
  }

  const assigned = new Set<AppView>([SIDEBAR_HOME_ID]);
  const resolved = SIDEBAR_GROUPS.map((group) => {
    const groupItems: T[] = [];
    for (const id of group.itemIds) {
      const found = itemMap.get(id);
      if (found) {
        groupItems.push(found);
        assigned.add(id);
      }
    }
    return { group, items: groupItems };
  });

  // Safety net: keep any extra uncategorized items visible instead of hiding/deleting them
  const extras = items.filter((item) => !assigned.has(item.id));
  if (extras.length > 0) {
    const adminEntry = resolved.find((entry) => entry.group.id === 'admin');
    if (adminEntry) {
      adminEntry.items.push(...extras);
    }
  }

  return resolved;
}
