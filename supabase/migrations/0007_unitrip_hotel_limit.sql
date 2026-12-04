-- Limite de hotéis por votação sobe de 20 para 30 (a família quis comparar mais opções).
-- Mesma função de 0001, só muda o limite; create or replace mantém os grants existentes.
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
  if (select count(*) from unitrip_hotels where trip_id = me.trip_id) >= 30 then
    raise exception 'unitrip: no máximo 30 hotéis por votação' using errcode = '54000';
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

revoke all on function public.unitrip_add_hotel(text, text, text, jsonb) from public;
grant execute on function public.unitrip_add_hotel(text, text, text, jsonb) to anon, authenticated;
