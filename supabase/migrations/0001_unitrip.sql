-- UniTrip: votação de hotel em família.
-- As tabelas vivem no schema public de um projeto compartilhado, por isso o prefixo unitrip_.
-- Nenhuma tabela é acessível diretamente pelo cliente (RLS ligado e sem políticas):
-- todo acesso passa pelas funções RPC security definer abaixo, que validam o token do participante.

create table if not exists public.unitrip_trips (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null check (char_length(title) between 1 and 120),
  destination text check (char_length(destination) <= 160),
  destination_lat double precision,
  destination_lng double precision,
  start_date date,
  end_date date,
  notes text check (char_length(notes) <= 2000),
  pois jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'closed')),
  winner_hotel_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.unitrip_participants (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.unitrip_trips (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  email text not null check (char_length(email) between 3 and 200),
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists unitrip_participants_trip_email
  on public.unitrip_participants (trip_id, lower(email));

create table if not exists public.unitrip_hotels (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.unitrip_trips (id) on delete cascade,
  url text not null check (char_length(url) <= 2000),
  name text not null check (char_length(name) between 1 and 160),
  data jsonb not null default '{}'::jsonb,
  added_by uuid references public.unitrip_participants (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists unitrip_hotels_trip on public.unitrip_hotels (trip_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'unitrip_trips_winner_fk') then
    alter table public.unitrip_trips
      add constraint unitrip_trips_winner_fk
      foreign key (winner_hotel_id) references public.unitrip_hotels (id) on delete set null;
  end if;
end $$;

create table if not exists public.unitrip_votes (
  participant_id uuid primary key references public.unitrip_participants (id) on delete cascade,
  trip_id uuid not null references public.unitrip_trips (id) on delete cascade,
  hotel_id uuid not null references public.unitrip_hotels (id) on delete cascade,
  comment text check (char_length(comment) <= 500),
  updated_at timestamptz not null default now()
);
create index if not exists unitrip_votes_trip on public.unitrip_votes (trip_id);
create index if not exists unitrip_votes_hotel on public.unitrip_votes (hotel_id);

-- Registro de pesquisas, usado pela Edge Function para limitar abuso (custo de IA).
create table if not exists public.unitrip_research_log (
  id bigint generated always as identity primary key,
  trip_id uuid references public.unitrip_trips (id) on delete cascade,
  url text,
  ai_used boolean not null default false,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists unitrip_research_log_created on public.unitrip_research_log (created_at);

alter table public.unitrip_trips enable row level security;
alter table public.unitrip_participants enable row level security;
alter table public.unitrip_hotels enable row level security;
alter table public.unitrip_votes enable row level security;
alter table public.unitrip_research_log enable row level security;

revoke all on public.unitrip_trips, public.unitrip_participants, public.unitrip_hotels,
  public.unitrip_votes, public.unitrip_research_log from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers (não expostos ao cliente)
-- ---------------------------------------------------------------------------

create or replace function public.unitrip_new_slug()
returns text
language plpgsql
set search_path = public
as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  candidate text;
begin
  loop
    candidate := '';
    for i in 1..7 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from unitrip_trips where slug = candidate);
  end loop;
  return candidate;
end $$;

create or replace function public.unitrip_me(p_token text)
returns public.unitrip_participants
language sql
stable
set search_path = public
as $$
  select * from unitrip_participants where token = p_token and p_token is not null and length(p_token) >= 32 limit 1;
$$;

create or replace function public.unitrip_require_admin(p_token text)
returns public.unitrip_participants
language plpgsql
stable
set search_path = public
as $$
declare
  me unitrip_participants;
begin
  me := unitrip_me(p_token);
  if me.id is null then
    raise exception 'unitrip: token inválido' using errcode = '28000';
  end if;
  if not me.is_admin then
    raise exception 'unitrip: apenas quem criou a votação pode fazer isso' using errcode = '42501';
  end if;
  return me;
end $$;

create or replace function public.unitrip_clean_email(p_email text)
returns text
language plpgsql
immutable
as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'unitrip: e-mail inválido' using errcode = '22023';
  end if;
  return e;
end $$;

revoke all on function public.unitrip_new_slug(), public.unitrip_me(text),
  public.unitrip_require_admin(text), public.unitrip_clean_email(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- API pública (RPC)
-- ---------------------------------------------------------------------------

create or replace function public.unitrip_create_trip(
  p_title text,
  p_destination text,
  p_destination_lat double precision,
  p_destination_lng double precision,
  p_start date,
  p_end date,
  p_notes text,
  p_pois jsonb,
  p_name text,
  p_email text
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t unitrip_trips;
  p unitrip_participants;
begin
  if coalesce(trim(p_title), '') = '' then
    raise exception 'unitrip: dê um nome para a viagem' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'unitrip: informe seu nome' using errcode = '22023';
  end if;
  if p_pois is not null and (jsonb_typeof(p_pois) <> 'array' or jsonb_array_length(p_pois) > 12) then
    raise exception 'unitrip: no máximo 12 pontos de interesse' using errcode = '22023';
  end if;

  insert into unitrip_trips (slug, title, destination, destination_lat, destination_lng, start_date, end_date, notes, pois)
  values (unitrip_new_slug(), trim(p_title), nullif(trim(p_destination), ''), p_destination_lat, p_destination_lng,
          p_start, p_end, nullif(trim(p_notes), ''), coalesce(p_pois, '[]'::jsonb))
  returning * into t;

  insert into unitrip_participants (trip_id, name, email, is_admin)
  values (t.id, trim(p_name), unitrip_clean_email(p_email), true)
  returning * into p;

  return json_build_object('slug', t.slug, 'token', p.token, 'participant_id', p.id);
end $$;

create or replace function public.unitrip_get_trip(p_slug text, p_token text default null)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t unitrip_trips;
  me unitrip_participants;
  am_admin boolean := false;
begin
  select * into t from unitrip_trips where slug = lower(trim(p_slug));
  if t.id is null then
    return null;
  end if;

  me := unitrip_me(p_token);
  if me.id is not null and me.trip_id <> t.id then
    me := null;
  end if;
  am_admin := coalesce(me.is_admin, false);

  return json_build_object(
    'trip', json_build_object(
      'id', t.id, 'slug', t.slug, 'title', t.title, 'destination', t.destination,
      'destination_lat', t.destination_lat, 'destination_lng', t.destination_lng,
      'start_date', t.start_date, 'end_date', t.end_date, 'notes', t.notes, 'pois', t.pois,
      'status', t.status, 'winner_hotel_id', t.winner_hotel_id, 'created_at', t.created_at
    ),
    'hotels', coalesce((
      select json_agg(json_build_object(
        'id', h.id, 'url', h.url, 'name', h.name, 'data', h.data,
        'created_at', h.created_at, 'updated_at', h.updated_at
      ) order by h.created_at)
      from unitrip_hotels h where h.trip_id = t.id
    ), '[]'::json),
    'participants', coalesce((
      select json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'is_admin', p.is_admin, 'created_at', p.created_at,
        'email', case when am_admin or p.id = me.id then p.email else null end
      ) order by p.created_at)
      from unitrip_participants p where p.trip_id = t.id
    ), '[]'::json),
    'votes', coalesce((
      select json_agg(json_build_object(
        'participant_id', v.participant_id, 'hotel_id', v.hotel_id,
        'comment', v.comment, 'updated_at', v.updated_at
      ) order by v.updated_at)
      from unitrip_votes v where v.trip_id = t.id
    ), '[]'::json),
    'me', case when me.id is null then null else json_build_object(
      'id', me.id, 'name', me.name, 'email', me.email, 'is_admin', me.is_admin
    ) end
  );
end $$;

-- Entrar na votação. Um e-mail já cadastrado na viagem recupera o mesmo participante
-- (é assim que alguém troca de celular). Pensado para uso em família, não para segredo.
create or replace function public.unitrip_join(p_slug text, p_name text, p_email text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t unitrip_trips;
  p unitrip_participants;
  e text := unitrip_clean_email(p_email);
begin
  select * into t from unitrip_trips where slug = lower(trim(p_slug));
  if t.id is null then
    raise exception 'unitrip: votação não encontrada' using errcode = 'P0002';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'unitrip: informe seu nome' using errcode = '22023';
  end if;

  select * into p from unitrip_participants where trip_id = t.id and lower(email) = e;
  if p.id is null then
    if (select count(*) from unitrip_participants where trip_id = t.id) >= 60 then
      raise exception 'unitrip: esta votação já tem participantes demais' using errcode = '54000';
    end if;
    insert into unitrip_participants (trip_id, name, email)
    values (t.id, trim(p_name), e)
    returning * into p;
  else
    update unitrip_participants set name = trim(p_name) where id = p.id returning * into p;
  end if;

  return json_build_object('token', p.token, 'participant_id', p.id);
end $$;

create or replace function public.unitrip_vote(p_token text, p_hotel_id uuid, p_comment text default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_me(p_token);
  t unitrip_trips;
begin
  if me.id is null then
    raise exception 'unitrip: entre na votação antes de votar' using errcode = '28000';
  end if;
  select * into t from unitrip_trips where id = me.trip_id;
  if t.status <> 'open' then
    raise exception 'unitrip: a votação já foi encerrada' using errcode = '55000';
  end if;
  if not exists (select 1 from unitrip_hotels where id = p_hotel_id and trip_id = t.id) then
    raise exception 'unitrip: hotel não encontrado nesta votação' using errcode = 'P0002';
  end if;

  insert into unitrip_votes (participant_id, trip_id, hotel_id, comment, updated_at)
  values (me.id, t.id, p_hotel_id, nullif(trim(p_comment), ''), now())
  on conflict (participant_id) do update
    set hotel_id = excluded.hotel_id, comment = excluded.comment, updated_at = now();

  return json_build_object('ok', true);
end $$;

create or replace function public.unitrip_clear_vote(p_token text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_me(p_token);
begin
  if me.id is null then
    raise exception 'unitrip: token inválido' using errcode = '28000';
  end if;
  if (select status from unitrip_trips where id = me.trip_id) <> 'open' then
    raise exception 'unitrip: a votação já foi encerrada' using errcode = '55000';
  end if;
  delete from unitrip_votes where participant_id = me.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.unitrip_add_hotel(p_token text, p_url text, p_name text, p_data jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
  h unitrip_hotels;
begin
  if (select count(*) from unitrip_hotels where trip_id = me.trip_id) >= 20 then
    raise exception 'unitrip: no máximo 20 hotéis por votação' using errcode = '54000';
  end if;
  if pg_column_size(p_data) > 400000 then
    raise exception 'unitrip: dados do hotel grandes demais' using errcode = '54000';
  end if;
  insert into unitrip_hotels (trip_id, url, name, data, added_by)
  values (me.trip_id, trim(p_url), trim(p_name), coalesce(p_data, '{}'::jsonb), me.id)
  returning * into h;
  update unitrip_trips set updated_at = now() where id = me.trip_id;
  return json_build_object('id', h.id);
end $$;

create or replace function public.unitrip_update_hotel(p_token text, p_hotel_id uuid, p_name text, p_data jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  if pg_column_size(p_data) > 400000 then
    raise exception 'unitrip: dados do hotel grandes demais' using errcode = '54000';
  end if;
  update unitrip_hotels
     set name = coalesce(nullif(trim(p_name), ''), name),
         data = coalesce(p_data, data),
         updated_at = now()
   where id = p_hotel_id and trip_id = me.trip_id;
  if not found then
    raise exception 'unitrip: hotel não encontrado' using errcode = 'P0002';
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.unitrip_delete_hotel(p_token text, p_hotel_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  delete from unitrip_hotels where id = p_hotel_id and trip_id = me.trip_id;
  return json_build_object('ok', true);
end $$;

create or replace function public.unitrip_update_trip(
  p_token text,
  p_title text,
  p_destination text,
  p_destination_lat double precision,
  p_destination_lng double precision,
  p_start date,
  p_end date,
  p_notes text,
  p_pois jsonb
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  if coalesce(trim(p_title), '') = '' then
    raise exception 'unitrip: dê um nome para a viagem' using errcode = '22023';
  end if;
  if p_pois is not null and (jsonb_typeof(p_pois) <> 'array' or jsonb_array_length(p_pois) > 12) then
    raise exception 'unitrip: no máximo 12 pontos de interesse' using errcode = '22023';
  end if;
  update unitrip_trips
     set title = trim(p_title),
         destination = nullif(trim(p_destination), ''),
         destination_lat = p_destination_lat,
         destination_lng = p_destination_lng,
         start_date = p_start,
         end_date = p_end,
         notes = nullif(trim(p_notes), ''),
         pois = coalesce(p_pois, pois),
         updated_at = now()
   where id = me.trip_id;
  return json_build_object('ok', true);
end $$;

create or replace function public.unitrip_set_status(p_token text, p_status text, p_winner uuid default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  if p_status not in ('open', 'closed') then
    raise exception 'unitrip: status inválido' using errcode = '22023';
  end if;
  if p_winner is not null and not exists (select 1 from unitrip_hotels where id = p_winner and trip_id = me.trip_id) then
    raise exception 'unitrip: hotel vencedor inválido' using errcode = '22023';
  end if;
  update unitrip_trips
     set status = p_status,
         winner_hotel_id = case when p_status = 'closed' then p_winner else null end,
         updated_at = now()
   where id = me.trip_id;
  return json_build_object('ok', true);
end $$;

create or replace function public.unitrip_remove_participant(p_token text, p_participant_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  if p_participant_id = me.id then
    raise exception 'unitrip: você não pode remover a si mesmo' using errcode = '22023';
  end if;
  delete from unitrip_participants where id = p_participant_id and trip_id = me.trip_id;
  return json_build_object('ok', true);
end $$;

revoke all on function
  public.unitrip_create_trip(text, text, double precision, double precision, date, date, text, jsonb, text, text),
  public.unitrip_get_trip(text, text),
  public.unitrip_join(text, text, text),
  public.unitrip_vote(text, uuid, text),
  public.unitrip_clear_vote(text),
  public.unitrip_add_hotel(text, text, text, jsonb),
  public.unitrip_update_hotel(text, uuid, text, jsonb),
  public.unitrip_delete_hotel(text, uuid),
  public.unitrip_update_trip(text, text, text, double precision, double precision, date, date, text, jsonb),
  public.unitrip_set_status(text, text, uuid),
  public.unitrip_remove_participant(text, uuid)
from public;

grant execute on function
  public.unitrip_create_trip(text, text, double precision, double precision, date, date, text, jsonb, text, text),
  public.unitrip_get_trip(text, text),
  public.unitrip_join(text, text, text),
  public.unitrip_vote(text, uuid, text),
  public.unitrip_clear_vote(text),
  public.unitrip_add_hotel(text, text, text, jsonb),
  public.unitrip_update_hotel(text, uuid, text, jsonb),
  public.unitrip_delete_hotel(text, uuid),
  public.unitrip_update_trip(text, text, text, double precision, double precision, date, date, text, jsonb),
  public.unitrip_set_status(text, text, uuid),
  public.unitrip_remove_participant(text, uuid)
to anon, authenticated;

-- Aplicado depois (advisor de segurança do Supabase): search_path fixo também na função de e-mail.
alter function public.unitrip_clean_email(text) set search_path = public;
