-- ============================================================
-- townSimulation (리치타운) Phase 5-A Supabase 스키마 & RLS 정책
-- Supabase Dashboard > SQL Editor에 전체 복사 후 Run을 눌러 실행하세요.
-- ============================================================

-- 1) 공통 updated_at 자동 갱신 트리거 함수
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2) 유저 공개 프로필 테이블 (서로이웃 목록·검색·방문 대비)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null unique
    constraint profiles_nickname_length check (char_length(trim(nickname)) between 2 and 16),
  friend_code text not null unique
    constraint profiles_friend_code_format check (friend_code ~ '^RT-[A-Z0-9]{4,6}$'),
  town_name text not null default '햇살 리치타운'
    constraint profiles_town_name_length check (char_length(trim(town_name)) between 1 and 24),
  level integer not null default 1 check (level >= 1),
  population integer not null default 0 check (population >= 0),
  gold bigint not null default 500 check (gold >= 0),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_friend_code
  on public.profiles (friend_code);

create index if not exists idx_profiles_level_desc
  on public.profiles (level desc, last_seen_at desc);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- 3) 마을 전체 세이브 JSON 테이블 (1유저 1마을)
create table if not exists public.towns (
  id uuid primary key references auth.users(id) on delete cascade,
  town_data jsonb not null,
  extra_data jsonb not null default '{}'::jsonb,
  save_version integer not null default 2 check (save_version >= 1),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_towns_updated_at on public.towns;
create trigger trg_towns_updated_at
  before update on public.towns
  for each row execute function public.handle_updated_at();

-- 4) RLS(Row Level Security) 활성화
alter table public.profiles enable row level security;
alter table public.towns enable row level security;

-- 5) profiles RLS 정책
-- 누구나 조회(SELECT) 가능 → 서로이웃 검색·방문 지원
-- 생성/수정/삭제(INSERT/UPDATE/DELETE)는 오직 본인(auth.uid() = id)만 허용
drop policy if exists "profiles_select_public" on public.profiles;
create policy "profiles_select_public"
  on public.profiles for select
  using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own"
  on public.profiles for delete
  to authenticated
  using (auth.uid() = id);

-- 6) towns RLS 정책
-- 누구나 다른 유저의 마을을 조회(SELECT)해 방문할 수 있으며,
-- 저장/수정/삭제(INSERT/UPDATE/DELETE)는 오직 본인 계정만 허용
drop policy if exists "towns_select_public" on public.towns;
create policy "towns_select_public"
  on public.towns for select
  using (true);

drop policy if exists "towns_insert_own" on public.towns;
create policy "towns_insert_own"
  on public.towns for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "towns_update_own" on public.towns;
create policy "towns_update_own"
  on public.towns for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "towns_delete_own" on public.towns;
create policy "towns_delete_own"
  on public.towns for delete
  to authenticated
  using (auth.uid() = id);
