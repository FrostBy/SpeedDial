import { t } from './i18n.ts';
import { isRasterDataUrl, parseDialUrl, type Group } from './speedDial.ts';

export interface FvdImportResult {
  groups: Group[];
  links: number;
  previews: number;
  skippedGroups: number;
  skippedLinks: number;
  skippedPreviews: number;
}

const importErrors = {
  json: ['Could not read the FVD export as JSON.', 'В экспорте FVD не удалось прочитать JSON.'],
  structure: ['The FVD JSON export must contain db.groups and db.dials arrays.', 'В JSON экспорта FVD должны быть списки db.groups и db.dials.'],
} as const;

function importErrorMessage(code: keyof typeof importErrors): string {
  const [en, ru] = importErrors[code];
  return t(en, ru);
}

class FvdImportError extends Error {
  readonly code: keyof typeof importErrors;

  constructor(code: keyof typeof importErrors) {
    super(importErrorMessage(code));
    this.code = code;
  }
}

export function fvdImportProblem(error: unknown): string {
  return error instanceof FvdImportError ? importErrorMessage(error.code) : t('Could not read the FVD export.', 'Не удалось прочитать экспорт FVD.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integer(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) ? number : undefined;
}

function position(row: unknown): number {
  return (isRecord(row) ? integer(row.position) : undefined) ?? Number.MAX_SAFE_INTEGER;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseFvdExport(source: string): FvdImportResult {
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new FvdImportError('json');
  }

  if (!isRecord(value) || !isRecord(value.db) || !Array.isArray(value.db.groups) || !Array.isArray(value.db.dials)) {
    throw new FvdImportError('structure');
  }

  const groups = new Map<number, Group>();
  const result: FvdImportResult = { groups: [], links: 0, previews: 0, skippedGroups: 0, skippedLinks: 0, skippedPreviews: 0 };

  const groupRows: unknown[] = value.db.groups;
  for (const row of groupRows.toSorted((a, b) => position(a) - position(b))) {
    const id = isRecord(row) ? integer(row.id) : undefined;
    const name = isRecord(row) ? text(row.name) : '';
    if (id === undefined || !name || groups.has(id)) {
      result.skippedGroups++;
      continue;
    }
    groups.set(id, { id: crypto.randomUUID(), name, dials: [] });
  }

  const dialRows: unknown[] = value.db.dials;
  for (const row of dialRows.toSorted((a, b) => position(a) - position(b))) {
    const groupId = isRecord(row) ? integer(row.group_id) : undefined;
    const group = groupId === undefined ? undefined : groups.get(groupId);
    const url = isRecord(row) ? parseDialUrl(text(row.url)) : undefined;
    if (!isRecord(row) || !group || !url) {
      result.skippedLinks++;
      continue;
    }

    const dial = {
      id: crypto.randomUUID(),
      title: text(row.title) || text(row.auto_title) || url.hostname,
      url: url.href,
    };
    const preview = [row.thumb, row.thumb_url].find(isRasterDataUrl);
    if (preview) {
      result.previews++;
      group.dials.push({ ...dial, preview, previewLocked: true });
    } else {
      if (text(row.thumb) || text(row.thumb_url)) result.skippedPreviews++;
      group.dials.push(dial);
    }
    result.links++;
  }

  result.groups = [...groups.values()];
  return result;
}
