-- Dva řádky = dva lidé. Tajný token v odkazu je jediný "účet".
create table public.pair (
  token uuid primary key default gen_random_uuid(),
  drawing text,
  sent_at timestamptz
);
insert into public.pair default values;
insert into public.pair default values;

-- Bez policies: tabulka je dostupná jen přes dvě funkce níže.
alter table public.pair enable row level security;
revoke all on public.pair from public, anon, authenticated;

create function public.send_drawing(p_token uuid, p_image text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_image is null or length(p_image) > 1000000
     or p_image !~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' then
    raise exception 'invalid image';
  end if;
  update public.pair set drawing = p_image, sent_at = now() where token = p_token;
  if not found then raise exception 'unknown token'; end if;
end $$;

-- shortcut: "partner" je ten druhý řádek, pro víc lidí přidat sloupec s dvojicí.
create function public.get_drawing(p_token uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pair where token = p_token) then
    raise exception 'unknown token';
  end if;
  return (select drawing from public.pair where token <> p_token);
end $$;

revoke execute on function public.send_drawing(uuid, text) from public, authenticated;
revoke execute on function public.get_drawing(uuid) from public, authenticated;
grant execute on function public.send_drawing(uuid, text) to anon;
grant execute on function public.get_drawing(uuid) to anon;
