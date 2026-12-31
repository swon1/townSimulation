-- ============================================================
-- townSimulation (리치타운) Phase 5-B 소셜 스키마 & RLS 정책
-- (사전 조건: supabase/schema.sql 이 먼저 실행되어 있어야 합니다.)
-- Supabase Dashboard > SQL Editor에 전체 복사 후 Run을 눌러 실행하세요.
-- ============================================================

-- 1) 서로이웃 관계 테이블 (neighbors)
create table if not exists public.neighbors (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint neighbors_no_self check (requester_id <> addressee_id)
);

-- A->B, B->A 중복 신청 방지 유니크 인덱스
create unique index if not exists idx_neighbors_unique_pair
  on public.neighbors (
    least(requester_id, addressee_id),
    greatest(requester_id, addressee_id)
  );

create index if not exists idx_neighbors_requester
  on public.neighbors (requester_id, status);

create index if not exists idx_neighbors_addressee
  on public.neighbors (addressee_id, status);

drop trigger if exists trg_neighbors_updated_at on public.neighbors;
create trigger trg_neighbors_updated_at
  before update on public.neighbors
  for each row execute function public.handle_updated_at();

-- 2) 일손 돕기 기록 테이블 (visit_helps)
create table if not exists public.visit_helps (
  id uuid primary key default gen_random_uuid(),
  visitor_id uuid not null references public.profiles(id) on delete cascade,
  visitor_nickname text not null,
  target_town_id uuid not null references public.profiles(id) on delete cascade,
  building_id text not null,
  help_date date not null,
  bonus_gold integer not null default 120 check (bonus_gold >= 0),
  claimed_by_owner boolean not null default false,
  created_at timestamptz not null default now(),
  constraint visit_helps_no_self check (visitor_id <> target_town_id),
  constraint visit_helps_unique_building_per_day
    unique (visitor_id, target_town_id, building_id, help_date)
);

create index if not exists idx_visit_helps_visitor_day
  on public.visit_helps (visitor_id, target_town_id, help_date);

create index if not exists idx_visit_helps_owner_unclaimed
  on public.visit_helps (target_town_id, claimed_by_owner)
  where claimed_by_owner = false;

-- DB 레벨 하루 이웃당 최대 3회 제한 트리거
create or replace function public.enforce_daily_visit_help_limit()
returns trigger
language plpgsql
as $$
declare
  today_count integer;
begin
  select count(*)
    into today_count
    from public.visit_helps
   where visitor_id = new.visitor_id
     and target_town_id = new.target_town_id
     and help_date = new.help_date;

  if today_count >= 3 then
    raise exception 'DAILY_HELP_LIMIT_EXCEEDED: 하루에 같은 이웃 마을은 최대 3회까지 일손을 도울 수 있습니다.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_visit_helps_daily_limit on public.visit_helps;
create trigger trg_visit_helps_daily_limit
  before insert on public.visit_helps
  for each row execute function public.enforce_daily_visit_help_limit();

-- 3) 마을 방명록 테이블 (guestbooks)
create table if not exists public.guestbooks (
  id uuid primary key default gen_random_uuid(),
  target_town_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_nickname text not null,
  message text not null
    constraint guestbooks_message_length check (char_length(trim(message)) between 1 and 120),
  created_at timestamptz not null default now()
);

create index if not exists idx_guestbooks_town_recent
  on public.guestbooks (target_town_id, created_at desc);

-- 4) RLS 활성화
alter table public.neighbors enable row level security;
alter table public.visit_helps enable row level security;
alter table public.guestbooks enable row level security;

-- neighbors RLS: 당사자만 조회, 본인만 신청(pending), 수신자만 수락, 당사자 모두 취소/거절/삭제
drop policy if exists "neighbors_select_own" on public.neighbors;
create policy "neighbors_select_own"
  on public.neighbors for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

drop policy if exists "neighbors_insert_requester" on public.neighbors;
create policy "neighbors_insert_requester"
  on public.neighbors for insert to authenticated
  with check (auth.uid() = requester_id and status = 'pending');

drop policy if exists "neighbors_update_addressee" on public.neighbors;
create policy "neighbors_update_addressee"
  on public.neighbors for update to authenticated
  using (auth.uid() = addressee_id)
  with check (auth.uid() = addressee_id);

drop policy if exists "neighbors_delete_party" on public.neighbors;
create policy "neighbors_delete_party"
  on public.neighbors for delete to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- visit_helps RLS: 방문자·마을주인 조회, 방문자만 등록, 마을주인만 수령완료(claimed_by_owner) 갱신
drop policy if exists "visit_helps_select_party" on public.visit_helps;
create policy "visit_helps_select_party"
  on public.visit_helps for select to authenticated
  using (auth.uid() = visitor_id or auth.uid() = target_town_id);

drop policy if exists "visit_helps_insert_visitor" on public.visit_helps;
create policy "visit_helps_insert_visitor"
  on public.visit_helps for insert to authenticated
  with check (auth.uid() = visitor_id and visitor_id <> target_town_id);

drop policy if exists "visit_helps_update_owner_claim" on public.visit_helps;
create policy "visit_helps_update_owner_claim"
  on public.visit_helps for update to authenticated
  using (auth.uid() = target_town_id)
  with check (auth.uid() = target_town_id);

-- guestbooks RLS: 누구나 열람, 로그인 유저 작성(author_id = 본인), 작성자 또는 마을 주인 삭제
drop policy if exists "guestbooks_select_public" on public.guestbooks;
create policy "guestbooks_select_public"
  on public.guestbooks for select
  using (true);

drop policy if exists "guestbooks_insert_author" on public.guestbooks;
create policy "guestbooks_insert_author"
  on public.guestbooks for insert to authenticated
  with check (auth.uid() = author_id);

drop policy if exists "guestbooks_delete_author_or_owner" on public.guestbooks;
create policy "guestbooks_delete_author_or_owner"
  on public.guestbooks for delete to authenticated
  using (auth.uid() = author_id or auth.uid() = target_town_id);
