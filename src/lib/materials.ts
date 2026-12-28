import { supabase } from './supabase';
import type { StudyMaterial } from '../types';

/** Only what the site shows or filters by; the view has more. */
const COLUMNS =
  'id, uploader_key, uploader_name, uploader_department, uploader_program, faculty_initial, course_code, ' +
  'semester, file_type, drive_file_id, file_name, file_size_bytes, created_at, status';
const PAGE = 1000;
const CACHE_KEY = 'ewumate_vault_materials_v1';
/** Edits that change neither the count nor the newest file show up after this long. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

interface Cached {
  stamp: string;
  savedAt: number;
  rows: StudyMaterial[];
}

function readCache(): Cached | null {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Cached | null;
    return c && Array.isArray(c.rows) && Date.now() - c.savedAt < MAX_AGE_MS ? c : null;
  } catch {
    return null;
  }
}

function writeCache(c: Cached) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    // Storage full or blocked: the site still works, it just downloads again.
  }
}

/** Changes when a file is added, approved or removed. One row, so it costs almost nothing. */
async function currentStamp(): Promise<string> {
  const { data, count, error } = await supabase
    .from('public_study_materials')
    .select('id, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id')
    .limit(1);
  if (error) throw error;
  return `${count}|${data?.[0]?.id ?? ''}|${data?.[0]?.created_at ?? ''}`;
}

/**
 * Every approved material, newest first. The list is about 1 MB, so it is kept
 * in the browser and downloaded again only when it changed on the server.
 */
export async function loadMaterials(): Promise<StudyMaterial[]> {
  const cached = readCache();
  const stamp = await currentStamp();
  if (cached && cached.stamp === stamp) return cached.rows;

  const rows: StudyMaterial[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('public_study_materials')
      .select(COLUMNS)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as unknown as StudyMaterial[];
    // The public view gives uploader_key (a hash of the uploader's id) instead of
    // the id itself. The rest of the site only needs a stable per-contributor
    // key, so it keeps using uploader_id for it.
    rows.push(...page.map((m) => ({ ...m, uploader_id: m.uploader_key })));
    if (page.length < PAGE) break;
  }
  writeCache({ stamp, savedAt: Date.now(), rows });
  return rows;
}
