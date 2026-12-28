import type { Category, DrugFull } from '../types/pharmacology';

export const MAX_CATEGORY_DEPTH = 5;

export interface CategoryTreeNode {
  category: Category;
  children: CategoryTreeNode[];
  directDrugCount: number;
  totalDrugCount: number;
  depth: number;
}

export function compareCategoriesByOrder(a: Category, b: Category): number {
  const orderA = Number.isFinite(Number(a.order)) ? Number(a.order) : 0;
  const orderB = Number.isFinite(Number(b.order)) ? Number(b.order) : 0;
  if (orderA !== orderB) return orderA - orderB;
  const nameDiff = (a.nameAr || '').localeCompare(b.nameAr || '', 'ar');
  if (nameDiff !== 0) return nameDiff;
  const createdDiff = (a.createdAt || '').localeCompare(b.createdAt || '');
  if (createdDiff !== 0) return createdDiff;
  return a.id.localeCompare(b.id);
}

export function buildCategoryTree(
  categories: Category[],
  drugs: DrugFull[]
): CategoryTreeNode[] {
  const linkGroupMembers = new Map<string, string[]>();
  const categoryById = new Map<string, Category>();
  for (const cat of categories) {
    categoryById.set(cat.id, cat);
    const gid = (cat.linkGroupId || '').trim();
    if (!gid) continue;
    let list = linkGroupMembers.get(gid);
    if (!list) {
      list = [cat.id];
      linkGroupMembers.set(gid, list);
    } else {
      list.push(cat.id);
    }
  }

  const directDrugIdsMap = new Map<string, Set<string>>();
  const addDirectWithGroup = (catId: string, drugId: string) => {
    const addOne = (targetId: string) => {
      let set = directDrugIdsMap.get(targetId);
      if (!set) {
        set = new Set<string>();
        directDrugIdsMap.set(targetId, set);
      }
      set.add(drugId);
    };
    addOne(catId);
    const gid = (categoryById.get(catId)?.linkGroupId || '').trim();
    if (gid) {
      const members = linkGroupMembers.get(gid);
      if (members && members.length >= 2) {
        for (const memberId of members) {
          addOne(memberId);
        }
      }
    }
  };
  for (const d of drugs) {
    if (d.categoryId) {
      addDirectWithGroup(d.categoryId, d.id);
    }
    if (Array.isArray(d.linkedCategoryIds)) {
      for (const linkedId of d.linkedCategoryIds) {
        if (linkedId) addDirectWithGroup(linkedId, d.id);
      }
    }
  }

  const childrenByParent = new Map<string | null, Category[]>();
  for (const cat of categories) {
    const key = cat.parentId || null;
    const arr = childrenByParent.get(key) || [];
    arr.push(cat);
    childrenByParent.set(key, arr);
  }
  for (const arr of childrenByParent.values()) {
    arr.sort(compareCategoriesByOrder);
  }

  const buildNode = (
    cat: Category,
    depth: number,
    visited: Set<string>
  ): { node: CategoryTreeNode; uniqueIds: Set<string> } => {
    const directSet = directDrugIdsMap.get(cat.id);
    const directDrugCount = directSet ? directSet.size : 0;
    if (visited.has(cat.id)) {
      const uniqueIds = new Set<string>(directSet);
      return {
        node: {
          category: cat,
          children: [],
          directDrugCount,
          totalDrugCount: uniqueIds.size,
          depth,
        },
        uniqueIds,
      };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(cat.id);

    const rawChildren = childrenByParent.get(cat.id) || [];
    const uniqueIds = new Set<string>(directSet);
    const children: CategoryTreeNode[] = [];
    for (const child of rawChildren) {
      const built = buildNode(child, depth + 1, nextVisited);
      children.push(built.node);
      for (const id of built.uniqueIds) uniqueIds.add(id);
    }

    return {
      node: {
        category: cat,
        children,
        directDrugCount,
        totalDrugCount: uniqueIds.size,
        depth,
      },
      uniqueIds,
    };
  };

  const roots = childrenByParent.get(null) || [];
  return roots.map((root) => buildNode(root, 0, new Set()).node);
}

const categoryMapCache = new WeakMap<Category[], Map<string, Category>>();
const categoryPathCache = new WeakMap<Category[], Map<string, Category[]>>();

export function getCategoryMap(categories: Category[]): Map<string, Category> {
  let map = categoryMapCache.get(categories);
  if (!map) {
    map = new Map<string, Category>();
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      map.set(cat.id, cat);
    }
    categoryMapCache.set(categories, map);
  }
  return map;
}

export function getCategoryPath(categoryId: string | null, categories: Category[]): Category[] {
  if (!categoryId) return [];
  let pathById = categoryPathCache.get(categories);
  if (!pathById) {
    pathById = new Map<string, Category[]>();
    categoryPathCache.set(categories, pathById);
  }
  const cached = pathById.get(categoryId);
  if (cached) return cached;

  const catMap = getCategoryMap(categories);
  const path: Category[] = [];
  const visited = new Set<string>();
  let currentId: string | null = categoryId;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const cat = catMap.get(currentId);
    if (!cat) break;
    path.unshift(cat);
    currentId = cat.parentId;
  }

  pathById.set(categoryId, path);
  return path;
}

export function flattenCategoryTree(
  nodes: CategoryTreeNode[]
): Array<{ category: Category; depth: number; totalDrugCount: number; directDrugCount: number }> {
  const result: Array<{
    category: Category;
    depth: number;
    totalDrugCount: number;
    directDrugCount: number;
  }> = [];

  const visit = (node: CategoryTreeNode) => {
    result.push({
      category: node.category,
      depth: node.depth,
      totalDrugCount: node.totalDrugCount,
      directDrugCount: node.directDrugCount,
    });
    for (const child of node.children) {
      visit(child);
    }
  };

  for (const root of nodes) visit(root);
  return result;
}

export function getCategoryDepth(categoryId: string | null, categories: Category[]): number {
  if (!categoryId) return -1;
  return Math.max(0, getCategoryPath(categoryId, categories).length - 1);
}

export interface FiveLevelAncestry {
  main: Category | null;
  sub: Category | null;
  deep: Category | null;
  fine: Category | null;
  detail: Category | null;
  detailChain: Category[];
  mainId: string | null;
  subId: string | null;
  deepId: string | null;
  fineId: string | null;
  detailId: string | null;
}

export function getFiveLevelAncestry(
  categoryId: string | null,
  categories: Category[]
): FiveLevelAncestry {
  const path = getCategoryPath(categoryId, categories);
  const main = path[0] || null;
  const sub = path[1] || null;
  const deep = path[2] || null;
  const fine = path[3] || null;
  const detailChain = path.slice(4);
  const detail = detailChain.length > 0 ? detailChain[detailChain.length - 1] : null;
  return {
    main,
    sub,
    deep,
    fine,
    detail,
    detailChain,
    mainId: main?.id || null,
    subId: sub?.id || null,
    deepId: deep?.id || null,
    fineId: fine?.id || null,
    detailId: detail?.id || null,
  };
}

export interface FourLevelAncestry {
  main: Category | null;
  sub: Category | null;
  deep: Category | null;
  fine: Category | null;
  mainId: string | null;
  subId: string | null;
  deepId: string | null;
  fineId: string | null;
}

export function getFourLevelAncestry(
  categoryId: string | null,
  categories: Category[]
): FourLevelAncestry {
  const { main, sub, deep, fine, mainId, subId, deepId, fineId } = getFiveLevelAncestry(
    categoryId,
    categories
  );
  return {
    main,
    sub,
    deep,
    fine,
    mainId,
    subId,
    deepId,
    fineId,
  };
}

export interface ThreeLevelAncestry {
  main: Category | null;
  sub: Category | null;
  deep: Category | null;
  mainId: string | null;
  subId: string | null;
  deepId: string | null;
}

export function getThreeLevelAncestry(
  categoryId: string | null,
  categories: Category[]
): ThreeLevelAncestry {
  const { main, sub, deep, mainId, subId, deepId } = getFiveLevelAncestry(categoryId, categories);
  return {
    main,
    sub,
    deep,
    mainId,
    subId,
    deepId,
  };
}

const splitLevelsCache = new WeakMap<
  Category[],
  {
    mainCategories: Category[];
    subCategories: Category[];
    deepCategories: Category[];
    fineCategories: Category[];
    detailCategories: Category[];
  }
>();

export function splitCategoriesByFiveLevels(categories: Category[]): {
  mainCategories: Category[];
  subCategories: Category[];
  deepCategories: Category[];
  fineCategories: Category[];
  detailCategories: Category[];
} {
  const cached = splitLevelsCache.get(categories);
  if (cached) return cached;

  const mainCategories: Category[] = [];
  const subCategories: Category[] = [];
  const deepCategories: Category[] = [];
  const fineCategories: Category[] = [];
  const detailCategories: Category[] = [];

  for (const cat of categories) {
    const depth = getCategoryDepth(cat.id, categories);
    if (depth <= 0) mainCategories.push(cat);
    else if (depth === 1) subCategories.push(cat);
    else if (depth === 2) deepCategories.push(cat);
    else if (depth === 3) fineCategories.push(cat);
    else detailCategories.push(cat);
  }

  const res = { mainCategories, subCategories, deepCategories, fineCategories, detailCategories };
  splitLevelsCache.set(categories, res);
  return res;
}

export function splitCategoriesByFourLevels(categories: Category[]): {
  mainCategories: Category[];
  subCategories: Category[];
  deepCategories: Category[];
  fineCategories: Category[];
} {
  const { mainCategories, subCategories, deepCategories, fineCategories } =
    splitCategoriesByFiveLevels(categories);
  return { mainCategories, subCategories, deepCategories, fineCategories };
}

export function splitCategoriesByThreeLevels(categories: Category[]): {
  mainCategories: Category[];
  subCategories: Category[];
  deepCategories: Category[];
} {
  const { mainCategories, subCategories, deepCategories } = splitCategoriesByFiveLevels(categories);
  return { mainCategories, subCategories, deepCategories };
}

export function getOrderedSubtreeUnderParent(
  parentId: string | null,
  categories: Category[]
): Array<{ category: Category; relativeDepth: number }> {
  if (!parentId) return [];
  const childrenByParent = new Map<string, Category[]>();
  for (const cat of categories) {
    if (cat.parentId) {
      const arr = childrenByParent.get(cat.parentId) || [];
      arr.push(cat);
      childrenByParent.set(cat.parentId, arr);
    }
  }
  for (const arr of childrenByParent.values()) {
    arr.sort(compareCategoriesByOrder);
  }

  const result: Array<{ category: Category; relativeDepth: number }> = [];
  const visited = new Set<string>([parentId]);

  const visit = (pid: string, depth: number) => {
    const children = childrenByParent.get(pid) || [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.push({ category: child, relativeDepth: depth });
      visit(child.id, depth + 1);
    }
  };

  visit(parentId, 0);
  return result;
}

function normCatLabel(val?: string | null): string {
  return (val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function hasDuplicateCategorySibling(
  categories: Category[],
  parentId: string | null,
  nameAr: string,
  nameEn = '',
  excludeId?: string
): Category | undefined {
  const targetAr = normCatLabel(nameAr);
  const targetEn = normCatLabel(nameEn);
  return categories.find((cat) => {
    if (excludeId && cat.id === excludeId) return false;
    if ((cat.parentId || null) !== (parentId || null)) return false;
    const catAr = normCatLabel(cat.nameAr);
    const catEn = normCatLabel(cat.nameEn);
    if (targetAr && catAr && targetAr === catAr) return true;
    if (targetEn && catEn && targetEn === catEn) return true;
    return false;
  });
}
