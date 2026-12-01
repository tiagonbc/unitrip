-- O link comum não pode virar link de organizador.
-- Antes, quem digitasse o e-mail do organizador em "Entrar na votação" recebia o token dele
-- (o mesmo e-mail recupera o participante, para trocar de celular). Agora o e-mail do
-- organizador só entra pelo link de organizador; se perdeu o link, ele pede o envio para o
-- próprio e-mail (Edge Function unitrip-email, kind "organizer_recover").
-- Código de erro UTADM: o app reconhece e oferece mandar o link de organizador por e-mail.

create or replace function public.unitrip_join(
  p_slug text,
  p_name text,
  p_email text,
  p_rooms int default null,
  p_people int default null
)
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
  perform unitrip_check_party(p_rooms, p_people);

  select * into p from unitrip_participants where trip_id = t.id and lower(email) = e;
  if p.is_admin then
    raise exception 'unitrip: este e-mail é de quem organiza a votação. Abra o link de organizador para entrar.'
      using errcode = 'UTADM';
  end if;

  if p.id is null then
    if (select count(*) from unitrip_participants where trip_id = t.id) >= 60 then
      raise exception 'unitrip: esta votação já tem participantes demais' using errcode = '54000';
    end if;
    insert into unitrip_participants (trip_id, name, email, rooms, people)
    values (t.id, trim(p_name), e, p_rooms, p_people)
    returning * into p;
  else
    update unitrip_participants
       set name = trim(p_name),
           rooms = coalesce(p_rooms, rooms),
           people = coalesce(p_people, people)
     where id = p.id
    returning * into p;
  end if;

  return json_build_object('token', p.token, 'participant_id', p.id);
end $$;

revoke all on function public.unitrip_join(text, text, text, int, int) from public;
grant execute on function public.unitrip_join(text, text, text, int, int) to anon, authenticated;
