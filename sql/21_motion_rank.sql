-- ============================================================
-- 21_motion_rank.sql — 동작 분석 「순위(베타)」: 동의한 기기의 공 숫자를 익명으로 모아 같은 나이 안에서 내 자리를 알려 준다
--
-- 왜 : 구위 · 타구 점수(#470)는 공개된 나이별 평균과만 견준다. 같은 나이 안에서 내가 어디쯤인지는 숫자가 모여야 안다.
-- 변경 : a) public.motion_rank 표 — rid(기기마다 만든 무작위 번호, 계정 · 이름과 잇지 않음) · kind · level · value · created_at 만
--           RLS 켬 · 정책 없음 · anon/authenticated 표 권한 없음 = 아래 함수로만 넣고 읽는다
--        b) motion_rank_add(rid, kind, level, value) — 넣기. 값 범위 · 나이와 종류가 맞는지 검사,
--           같은 rid 는 하루 30줄까지 · 표 전체 10분에 300줄까지(넘으면 조용히 버림), 넣을 때 1년 지난 줄은 지운다(처리방침 3.)
--        c) motion_rank_get(kind, level, value) → (n, pct) — 같은 종류 · 나이에서 기기마다 가장 높은 값 하나씩 센다.
--           n = 기기 수, pct = value 보다 낮은 기기 비율을 10% 단위로 내림(0 · 10 · … · 90 — 「pct ~ pct+10%」).
--           n 이 30 보다 적으면 pct 는 null(몇 개로 순위를 내지 않는다). 한 줄씩의 값 · rid 는 돌려주지 않는다
--           10% 단위인 까닭: 정확한 개수를 주면 value 를 촘촘히 바꿔 물어 기기마다의 값을 되짚을 수 있다
--           ponytail: 가짜 rid 여러 개로 30대를 채우거나 순위를 흐릴 수 있다(베타). 문제되면 로그인 사용자만 보태게 바꿀 것
--        d) motion_rank_forget(rid) — 그 기기가 보탠 줄을 모두 지운다(동의를 끄면 앱이 부른다)
--        kind: speed(구속 km/h · 투수) · spin(회전수 rpm · 투수) · exit(타구 속도 km/h · 타자)
--        level: 투수 '10'~'18' · college · pro / 타자 es · jhs · hs (js/motion/stuff.js 의 PITCH_LEVELS · BAT_LEVELS 와 같은 값)
-- 클라이언트 : js/motion/rank.js — github.io 에서만, 자동화 브라우저 제외, 「익명으로 보태고 순위 보기」를 켠 기기만
--              함수가 없으면(이 파일 적용 전) 요청이 404 로 끝나고 화면은 「순위를 불러오지 못했어요」만 보인다
-- 적용 : SQL Editor 에서 통째로 1회 실행. DROP 없음 · 한 트랜잭션 · 이미 있으면 중단.
-- 되돌림 : 맨 아래 ROLLBACK 블록
-- ============================================================
begin;

do $$
begin
  if to_regclass('public.motion_rank') is not null then
    raise exception 'public.motion_rank 가 이미 있습니다(21 이 적용된 것으로 보입니다). 중단합니다.';
  end if;
end $$;

create table public.motion_rank (
  id bigint generated always as identity primary key,
  rid uuid not null,
  kind text not null check (kind in ('speed', 'spin', 'exit')),
  level text not null check (level in ('10', '11', '12', '13', '14', '15', '16', '17', '18', 'college', 'pro', 'es', 'jhs', 'hs')),
  value real not null,
  created_at timestamptz not null default now()
);
alter table public.motion_rank enable row level security;
revoke all on table public.motion_rank from anon, authenticated;
revoke all on sequence public.motion_rank_id_seq from anon, authenticated;   -- Supabase 는 새 순번에도 기본 권한을 준다
create index motion_rank_group on public.motion_rank (kind, level, rid);
create index motion_rank_rid_created on public.motion_rank (rid, created_at);
create index motion_rank_created on public.motion_rank (created_at);

-- 종류 · 나이 · 값이 말이 되는가(앱의 「이상한 결과는 저장 안 함」 범위보다 조금 넓게)
create function public.motion_rank_valid(p_kind text, p_level text, p_value real) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p_value is not null and case
    when p_kind in ('speed', 'spin') and p_level in ('10', '11', '12', '13', '14', '15', '16', '17', '18', 'college', 'pro') then
      case p_kind when 'speed' then p_value between 30 and 180 else p_value between 300 and 4000 end
    when p_kind = 'exit' and p_level in ('es', 'jhs', 'hs') then p_value between 20 and 220
    else false
  end
$$;

create function public.motion_rank_add(p_rid uuid, p_kind text, p_level text, p_value real) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_rid is null or not public.motion_rank_valid(p_kind, p_level, p_value) then
    raise exception '값이 올바르지 않습니다' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.motion_rank insert'));   -- 동시에 와도 차례로 센다
  if (select count(*) from public.motion_rank where rid = p_rid and created_at > now() - interval '1 day') >= 30 then
    return;
  end if;
  if (select count(*) from public.motion_rank where created_at > now() - interval '10 minutes') >= 300 then
    return;
  end if;
  delete from public.motion_rank where created_at < now() - interval '1 year';   -- 처리방침: 1년 지나면 지운다
  insert into public.motion_rank (rid, kind, level, value) values (p_rid, p_kind, p_level, p_value);
end $$;

create function public.motion_rank_get(p_kind text, p_level text, p_value real)
returns table (n integer, pct integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.motion_rank_valid(p_kind, p_level, p_value) then
    raise exception '값이 올바르지 않습니다' using errcode = '22023';
  end if;
  return query
    with best as (
      select max(m.value) as v from public.motion_rank m
      where m.kind = p_kind and m.level = p_level and m.created_at > now() - interval '1 year'
      group by m.rid
    )
    select count(*)::integer,
           case when count(*) >= 30 then least(9, floor(10.0 * count(*) filter (where best.v < p_value) / count(*)))::integer * 10 end
    from best;
end $$;

create function public.motion_rank_forget(p_rid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_rid is null then
    raise exception '값이 올바르지 않습니다' using errcode = '22023';
  end if;
  delete from public.motion_rank where rid = p_rid;
end $$;

revoke all on function public.motion_rank_valid(text, text, real) from public, anon, authenticated;   -- Supabase 는 새 함수에 anon 실행 권한을 따로 준다
revoke all on function public.motion_rank_add(uuid, text, text, real) from public;
revoke all on function public.motion_rank_get(text, text, real) from public;
revoke all on function public.motion_rank_forget(uuid) from public;
grant execute on function public.motion_rank_add(uuid, text, text, real) to anon, authenticated;
grant execute on function public.motion_rank_get(text, text, real) to anon, authenticated;
grant execute on function public.motion_rank_forget(uuid) to anon, authenticated;

commit;

-- ── 되돌림 (필요할 때만, 따로 실행) ──
-- begin;
-- drop function public.motion_rank_forget(uuid);
-- drop function public.motion_rank_get(text, text, real);
-- drop function public.motion_rank_add(uuid, text, text, real);
-- drop function public.motion_rank_valid(text, text, real);
-- drop table public.motion_rank;
-- commit;
