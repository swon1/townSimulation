import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CloudExtraData, UserProfile } from '../types/auth';
import type { NeighborTownSummary, TownSaveData } from '../types/save';
import { parseAndNormalizeTownSave } from './storage';

/**
 * Supabase 클라이언트 싱글턴 & DB(profiles / towns) 접근 헬퍼
 *
 * - .env.local에 VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY가 비어 있어도
 *   절대 크래시하지 않고 오프라인 게스트 모드로 안전하게 폴백합니다.
 */

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured =
  SUPABASE_URL.length > 0 &&
  SUPABASE_ANON_KEY.length > 0 &&
  !SUPABASE_URL.includes('your-project');

let cachedClient: SupabaseClient | null = null;

/** 설정된 Supabase 클라이언트를 반환합니다 (미설정 시 null). */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

interface ProfileRow {
  id: string;
  nickname: string;
  friend_code: string;
  town_name: string;
  level: number;
  population: number;
  gold: number;
  last_seen_at: string;
  created_at?: string;
  updated_at?: string;
}

interface TownRow {
  id: string;
  town_data: unknown;
  extra_data?: CloudExtraData | null;
  save_version: number;
  updated_at: string;
}

function mapProfileRow(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    nickname: row.nickname,
    friendCode: row.friend_code,
    townName: row.town_name,
    level: Number(row.level ?? 1),
    population: Number(row.population ?? 0),
    gold: Number(row.gold ?? 0),
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 헷갈리는 문자(0/O/I/1)를 제외한 고유 친구 코드 후보 생성 (예: RT-4821) */
export function generateFriendCode(): string {
  const digits = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let body = '';
  for (let i = 0; i < 4; i += 1) {
    body += digits[Math.floor(Math.random() * digits.length)];
  }
  return `RT-${body}`;
}

/** 특정 유저 ID의 공개 프로필을 조회합니다. */
export async function fetchUserProfile(
  userId: string,
): Promise<UserProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle<ProfileRow>();

  if (error) {
    throw new Error(`프로필 조회 실패: ${error.message}`);
  }
  return data ? mapProfileRow(data) : null;
}

/** 닉네임 중복 여부를 확인합니다 (사용 가능하면 true). */
export async function isNicknameAvailable(
  nickname: string,
  excludeUserId?: string,
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return true;

  const trimmed = nickname.trim();
  if (trimmed.length < 2) return false;

  const { data, error } = await client
    .from('profiles')
    .select('id')
    .eq('nickname', trimmed)
    .maybeSingle<{ id: string }>();

  if (error) {
    throw new Error(`닉네임 확인 실패: ${error.message}`);
  }
  if (!data) return true;
  return Boolean(excludeUserId && data.id === excludeUserId);
}

/** 최초 가입 시 유저 프로필을 생성합니다 (친구 코드 충돌 시 최대 5회 자동 재시도). */
export async function createUserProfile(params: {
  userId: string;
  nickname: string;
  townName: string;
  level: number;
  population: number;
  gold: number;
  preferredFriendCode?: string;
}): Promise<UserProfile> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase 환경 변수가 설정되지 않았습니다.');
  }

  let candidateCode = params.preferredFriendCode ?? generateFriendCode();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('profiles')
      .insert({
        id: params.userId,
        nickname: params.nickname.trim(),
        friend_code: candidateCode,
        town_name: params.townName.trim() || '햇살 리치타운',
        level: Math.max(1, Math.floor(params.level)),
        population: Math.max(0, Math.floor(params.population)),
        gold: Math.max(0, Math.floor(params.gold)),
        last_seen_at: nowIso,
      })
      .select('*')
      .single<ProfileRow>();

    if (!error && data) {
      return mapProfileRow(data);
    }

    // 친구 코드 고유 제약 충돌 시 새 코드로 재시도
    if (error?.code === '23505' && error.message.includes('friend_code')) {
      candidateCode = generateFriendCode();
      continue;
    }

    if (error?.code === '23505' && error.message.includes('nickname')) {
      throw new Error('이미 사용 중인 시장 닉네임입니다. 다른 이름을 입력해 주세요.');
    }

    throw new Error(error?.message ?? '프로필을 생성하지 못했습니다.');
  }

  throw new Error('고유 친구 코드 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.');
}

/** 프로필 요약 정보(마을 이름·레벨·인구·자산·마지막 접속)를 갱신합니다. */
export async function updateUserProfileSummary(params: {
  userId: string;
  townName?: string;
  nickname?: string;
  level?: number;
  population?: number;
  gold?: number;
}): Promise<UserProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const patch: Record<string, unknown> = {
    last_seen_at: new Date().toISOString(),
  };
  if (params.townName !== undefined) patch.town_name = params.townName.trim();
  if (params.nickname !== undefined) patch.nickname = params.nickname.trim();
  if (params.level !== undefined) patch.level = Math.max(1, Math.floor(params.level));
  if (params.population !== undefined) {
    patch.population = Math.max(0, Math.floor(params.population));
  }
  if (params.gold !== undefined) patch.gold = Math.max(0, Math.floor(params.gold));

  const { data, error } = await client
    .from('profiles')
    .update(patch)
    .eq('id', params.userId)
    .select('*')
    .maybeSingle<ProfileRow>();

  if (error) {
    if (error.code === '23505' && error.message.includes('nickname')) {
      throw new Error('이미 사용 중인 닉네임입니다.');
    }
    throw new Error(`프로필 갱신 실패: ${error.message}`);
  }
  return data ? mapProfileRow(data) : null;
}

/** Supabase towns 테이블에서 특정 유저의 클라우드 마을 데이터를 불러옵니다. */
export async function fetchCloudTown(userId: string): Promise<{
  town: TownSaveData;
  extra: CloudExtraData | null;
  updatedAt: string;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client
    .from('towns')
    .select('id, town_data, extra_data, save_version, updated_at')
    .eq('id', userId)
    .maybeSingle<TownRow>();

  if (error) {
    throw new Error(`클라우드 마을 조회 실패: ${error.message}`);
  }
  if (!data || !data.town_data) {
    return null;
  }

  const normalized = parseAndNormalizeTownSave(data.town_data, userId);
  return {
    town: {
      ...normalized,
      ownerId: userId,
    },
    extra: data.extra_data ?? null,
    updatedAt: data.updated_at,
  };
}

/** Supabase towns 테이블에 마을 세이브 + 선택적 미션/도감 스냅샷을 저장(upsert)합니다. */
export async function upsertCloudTown(params: {
  userId: string;
  town: TownSaveData;
  extra?: CloudExtraData;
}): Promise<{ updatedAt: string }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase 클라이언트가 초기화되지 않았습니다.');
  }

  const nowIso = new Date().toISOString();
  const payloadTown: TownSaveData = {
    ...params.town,
    ownerId: params.userId,
    savedAt: nowIso,
  };

  const { data, error } = await client
    .from('towns')
    .upsert(
      {
        id: params.userId,
        town_data: payloadTown,
        extra_data: params.extra ?? {},
        save_version: payloadTown.saveVersion,
      },
      { onConflict: 'id' },
    )
    .select('updated_at')
    .single<{ updated_at: string }>();

  if (error) {
    throw new Error(`클라우드 마을 저장 실패: ${error.message}`);
  }

  // profiles 공개 요약 정보도 함께 최신화 (실패해도 마을 저장 자체는 유지)
  try {
    await updateUserProfileSummary({
      userId: params.userId,
      townName: payloadTown.townName,
      level: payloadTown.resources.level,
      population: payloadTown.resources.population,
      gold: payloadTown.resources.gold,
    });
  } catch (profileErr) {
    console.warn('[클라우드] 프로필 요약 갱신 건너뜀:', profileErr);
  }

  return { updatedAt: data?.updated_at ?? nowIso };
}

/** 서로이웃 방문 목록(Phase 5-B 대비)을 profiles 테이블에서 조회합니다. */
export async function fetchNeighborProfiles(
  limit: number = 30,
): Promise<NeighborTownSummary[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client
    .from('profiles')
    .select('id, nickname, town_name, population, last_seen_at')
    .order('last_seen_at', { ascending: false })
    .limit(limit)
    .returns<
      Array<{
        id: string;
        nickname: string;
        town_name: string;
        population: number;
        last_seen_at: string;
      }>
    >();

  if (error || !data) {
    return [];
  }

  return data.map((row) => ({
    townId: row.id,
    ownerId: row.id,
    ownerNickname: row.nickname,
    townName: row.town_name,
    population: Number(row.population ?? 0),
    savedAt: row.last_seen_at,
  }));
}
