import { getKstDateKey } from '../data/missions';
import type { UserProfile } from '../types/auth';
import type {
  GuestbookEntry,
  NeighborRelation,
  NeighborStatus,
  RankingSortBy,
  VisitHelpRecord,
} from '../types/social';
import { getSupabaseClient } from './supabase';

/**
 * Phase 5-B Supabase 소셜 쿼리 모듈
 * - 서로이웃 신청/수락/거절/해제, 닉네임·친구코드 유저 검색, 추천 마을
 * - 하루 3회 일손 돕기 기록 조회·등록·주인 미수령 보너스 정산
 * - 마을 방명록 조회·작성·삭제
 * - 레벨 / 인구 / 총 자산 TOP 50 실시간 랭킹 보드
 */

export const MAX_DAILY_HELPS_PER_NEIGHBOR = 3;
export const VISIT_HELP_REWARD_GOLD = 120;
export const VISIT_HELP_REWARD_XP = 30;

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

interface NeighborRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: NeighborStatus;
  created_at: string;
}

interface VisitHelpRow {
  id: string;
  visitor_id: string;
  visitor_nickname: string;
  target_town_id: string;
  building_id: string;
  help_date: string;
  bonus_gold: number;
  claimed_by_owner: boolean;
  created_at: string;
}

interface GuestbookRow {
  id: string;
  target_town_id: string;
  author_id: string;
  author_nickname: string;
  message: string;
  created_at: string;
}

function mapProfile(row: ProfileRow): UserProfile {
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

function mapVisitHelp(row: VisitHelpRow): VisitHelpRecord {
  return {
    id: row.id,
    visitorId: row.visitor_id,
    visitorNickname: row.visitor_nickname,
    targetTownId: row.target_town_id,
    buildingId: row.building_id,
    helpDate: row.help_date,
    bonusGold: Number(row.bonus_gold ?? VISIT_HELP_REWARD_GOLD),
    claimedByOwner: Boolean(row.claimed_by_owner),
    createdAt: row.created_at,
  };
}

function mapGuestbook(row: GuestbookRow): GuestbookEntry {
  return {
    id: row.id,
    targetTownId: row.target_town_id,
    authorId: row.author_id,
    authorNickname: row.author_nickname,
    message: row.message,
    createdAt: row.created_at,
  };
}

/** 나의 서로이웃 목록과 받은/보낸 신청을 모두 조회합니다. */
export async function fetchMyNeighbors(
  myUserId: string,
): Promise<NeighborRelation[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data: rows, error } = await client
    .from('neighbors')
    .select('id, requester_id, addressee_id, status, created_at')
    .or(`requester_id.eq.${myUserId},addressee_id.eq.${myUserId}`)
    .order('created_at', { ascending: false })
    .returns<NeighborRow[]>();

  if (error) {
    throw new Error(`서로이웃 목록 조회 실패: ${error.message}`);
  }
  if (!rows || rows.length === 0) return [];

  const otherIds = [
    ...new Set(
      rows.map((r) =>
        r.requester_id === myUserId ? r.addressee_id : r.requester_id,
      ),
    ),
  ];

  const { data: profiles, error: pErr } = await client
    .from('profiles')
    .select('*')
    .in('id', otherIds)
    .returns<ProfileRow[]>();

  if (pErr) {
    throw new Error(`이웃 프로필 조회 실패: ${pErr.message}`);
  }

  const profileMap = new Map<string, UserProfile>();
  for (const p of profiles ?? []) {
    profileMap.set(p.id, mapProfile(p));
  }

  const relations: NeighborRelation[] = [];
  for (const r of rows) {
    const isOutgoing = r.requester_id === myUserId;
    const otherId = isOutgoing ? r.addressee_id : r.requester_id;
    const otherProfile = profileMap.get(otherId);
    if (!otherProfile) continue;

    relations.push({
      id: r.id,
      requesterId: r.requester_id,
      addresseeId: r.addressee_id,
      status: r.status,
      createdAt: r.created_at,
      otherProfile,
      direction: isOutgoing ? 'outgoing' : 'incoming',
    });
  }

  return relations;
}

/** 닉네임 또는 친구 코드(RT-XXXX)로 실제 유저를 검색합니다. */
export async function searchUsersByQuery(
  query: string,
  excludeUserId?: string,
): Promise<UserProfile[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const trimmed = query.trim();
  if (!trimmed) return [];

  const safe = trimmed.replace(/[%_,()]/g, '');
  if (!safe) return [];

  let builder = client
    .from('profiles')
    .select('*')
    .or(`nickname.ilike.%${safe}%,friend_code.ilike.%${safe.toUpperCase()}%`)
    .order('level', { ascending: false })
    .limit(20);

  if (excludeUserId) {
    builder = builder.neq('id', excludeUserId);
  }

  const { data, error } = await builder.returns<ProfileRow[]>();
  if (error) {
    throw new Error(`유저 검색 실패: ${error.message}`);
  }

  return (data ?? []).map(mapProfile);
}

/** 최근 활동한 추천 마을 목록을 조회합니다 (신규 유저도 바로 구경 가능). */
export async function fetchRecommendedTowns(
  excludeUserId?: string,
  limit: number = 20,
): Promise<UserProfile[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  let builder = client
    .from('profiles')
    .select('*')
    .order('last_seen_at', { ascending: false })
    .limit(limit);

  if (excludeUserId) {
    builder = builder.neq('id', excludeUserId);
  }

  const { data, error } = await builder.returns<ProfileRow[]>();
  if (error) {
    throw new Error(`추천 마을 조회 실패: ${error.message}`);
  }
  return (data ?? []).map(mapProfile);
}

/** 서로이웃 신청을 보냅니다. */
export async function sendNeighborRequest(
  requesterId: string,
  addresseeId: string,
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase가 연결되지 않았습니다.');

  const { error } = await client.from('neighbors').insert({
    requester_id: requesterId,
    addressee_id: addresseeId,
    status: 'pending',
  });

  if (error) {
    if (error.code === '23505') {
      throw new Error('이미 서로이웃이거나 신청이 진행 중입니다.');
    }
    throw new Error(`서로이웃 신청 실패: ${error.message}`);
  }
}

/** 받은 서로이웃 신청을 수락합니다. */
export async function acceptNeighborRequest(relationId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase가 연결되지 않았습니다.');

  const { error } = await client
    .from('neighbors')
    .update({ status: 'accepted' })
    .eq('id', relationId);

  if (error) {
    throw new Error(`서로이웃 수락 실패: ${error.message}`);
  }
}

/** 서로이웃 신청 거절 · 취소 또는 기존 서로이웃 관계를 해제합니다. */
export async function removeNeighborRelation(relationId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase가 연결되지 않았습니다.');

  const { error } = await client
    .from('neighbors')
    .delete()
    .eq('id', relationId);

  if (error) {
    throw new Error(`서로이웃 관계 삭제 실패: ${error.message}`);
  }
}

/** 오늘(KST) 내가 특정 이웃 마을에서 일손을 도운 건물 목록을 조회합니다. */
export async function fetchMyTodayHelpsForTown(
  visitorId: string,
  targetTownId: string,
): Promise<VisitHelpRecord[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const todayKst = getKstDateKey();
  const { data, error } = await client
    .from('visit_helps')
    .select('*')
    .eq('visitor_id', visitorId)
    .eq('target_town_id', targetTownId)
    .eq('help_date', todayKst)
    .returns<VisitHelpRow[]>();

  if (error) {
    throw new Error(`일손 돕기 이력 조회 실패: ${error.message}`);
  }
  return (data ?? []).map(mapVisitHelp);
}

/** 이웃 마을 건물 1곳의 일손을 돕고 DB에 기록합니다 (DB 트리거로 하루 최대 3회 제한). */
export async function recordVisitHelp(params: {
  visitorId: string;
  visitorNickname: string;
  targetTownId: string;
  buildingId: string;
  bonusGold?: number;
}): Promise<VisitHelpRecord> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase가 연결되지 않았습니다.');

  const todayKst = getKstDateKey();
  const { data, error } = await client
    .from('visit_helps')
    .insert({
      visitor_id: params.visitorId,
      visitor_nickname: params.visitorNickname,
      target_town_id: params.targetTownId,
      building_id: params.buildingId,
      help_date: todayKst,
      bonus_gold: params.bonusGold ?? VISIT_HELP_REWARD_GOLD,
      claimed_by_owner: false,
    })
    .select('*')
    .single<VisitHelpRow>();

  if (error) {
    if (error.message.includes('DAILY_HELP_LIMIT_EXCEEDED')) {
      throw new Error('오늘은 이 이웃 마을에서 이미 3회 모두 일손을 도왔어요!');
    }
    if (error.code === '23505') {
      throw new Error('오늘 이미 일손을 도운 건물입니다.');
    }
    throw new Error(`일손 돕기 기록 실패: ${error.message}`);
  }

  return mapVisitHelp(data);
}

/** 내 마을에 쌓인 미수령 이웃 일손 돕기 보너스 내역을 조회합니다. */
export async function fetchUnclaimedHelpsForOwner(
  ownerId: string,
): Promise<VisitHelpRecord[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client
    .from('visit_helps')
    .select('*')
    .eq('target_town_id', ownerId)
    .eq('claimed_by_owner', false)
    .order('created_at', { ascending: false })
    .limit(50)
    .returns<VisitHelpRow[]>();

  if (error) {
    console.warn('[소셜] 미수령 일손 보너스 조회 건너뜀:', error.message);
    return [];
  }
  return (data ?? []).map(mapVisitHelp);
}

/** 미수령 이웃 일손 보너스를 수령 완료 처리합니다. */
export async function markHelpsClaimedByOwner(helpIds: string[]): Promise<void> {
  const client = getSupabaseClient();
  if (!client || helpIds.length === 0) return;

  const { error } = await client
    .from('visit_helps')
    .update({ claimed_by_owner: true })
    .in('id', helpIds);

  if (error) {
    throw new Error(`일손 보너스 수령 처리 실패: ${error.message}`);
  }
}

/** 특정 마을의 방명록 최신 50건을 조회합니다. */
export async function fetchTownGuestbook(
  targetTownId: string,
): Promise<GuestbookEntry[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client
    .from('guestbooks')
    .select('*')
    .eq('target_town_id', targetTownId)
    .order('created_at', { ascending: false })
    .limit(50)
    .returns<GuestbookRow[]>();

  if (error) {
    throw new Error(`방명록 조회 실패: ${error.message}`);
  }
  return (data ?? []).map(mapGuestbook);
}

/** 방명록에 응원 메시지를 남깁니다. */
export async function postGuestbookMessage(params: {
  targetTownId: string;
  authorId: string;
  authorNickname: string;
  message: string;
}): Promise<GuestbookEntry> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase가 연결되지 않았습니다.');

  const clean = params.message.trim();
  if (clean.length < 1 || clean.length > 120) {
    throw new Error('방명록 메시지는 1~120자 이내로 작성해 주세요.');
  }

  const { data, error } = await client
    .from('guestbooks')
    .insert({
      target_town_id: params.targetTownId,
      author_id: params.authorId,
      author_nickname: params.authorNickname,
      message: clean,
    })
    .select('*')
    .single<GuestbookRow>();

  if (error) {
    throw new Error(`방명록 작성 실패: ${error.message}`);
  }
  return mapGuestbook(data);
}

/** 방명록 글을 삭제합니다 (작성자 본인 또는 마을 주인). */
export async function deleteGuestbookMessage(entryId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase가 연결되지 않았습니다.');

  const { error } = await client
    .from('guestbooks')
    .delete()
    .eq('id', entryId);

  if (error) {
    throw new Error(`방명록 삭제 실패: ${error.message}`);
  }
}

/** 전체 유저 TOP 50 실시간 랭킹 보드를 조회합니다 (레벨 / 인구 / 총 자산 순). */
export async function fetchTownRankings(
  sortBy: RankingSortBy,
  limit: number = 50,
): Promise<UserProfile[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .order(sortBy, { ascending: false })
    .order('level', { ascending: false })
    .order('last_seen_at', { ascending: false })
    .limit(limit)
    .returns<ProfileRow[]>();

  if (error) {
    throw new Error(`랭킹 조회 실패: ${error.message}`);
  }
  return (data ?? []).map(mapProfile);
}
