-- 001_grundtabellen.sql
-- Legt die drei Grundtabellen der Familienfinanzen-App an:
--   mitglieder  Wer Zugriff hat. Nur hier in Supabase änderbar, nicht über die App.
--   tresor      Der verschlüsselte Datenschlüssel. Nie das Finanz-Passwort selbst.
--   eintraege   Alle Finanzdaten, jeder Eintrag einzeln im Browser verschlüsselt.
-- Zugriff haben nur eingeloggte Personen, die in "mitglieder" stehen (Row Level Security).
--
-- Einmal komplett im Supabase-SQL-Editor ausführen. Das Skript läuft ganz oder gar nicht.
-- Es löscht nichts. Ein zweiter Lauf bricht mit "already exists" ab und ändert nichts.

begin;

-- ---------- Tabellen ----------

create table public.mitglieder (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  name        text not null,
  angelegt_am timestamptz not null default now()
);

create table public.tresor (
  id           smallint primary key default 1 check (id = 1), -- es gibt genau einen Tresor
  huellen      jsonb not null check (huellen ? 'passwort' and huellen ? 'notfall'),
  version      integer not null default 1,
  geaendert_am timestamptz not null default now()
);

create table public.eintraege (
  id            uuid primary key,
  iv            text not null check (length(iv) <= 64),
  daten         text not null check (length(daten) <= 100000),
  version       integer not null default 1,
  geaendert_am  timestamptz not null default now(),
  geaendert_von uuid default auth.uid()
);

-- ---------- Hilfsfunktionen (über die API nicht erreichbar) ----------

create schema privat;
revoke all on schema privat from public;
grant usage on schema privat to authenticated;

create function privat.ist_mitglied() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.mitglieder m where m.user_id = (select auth.uid()));
$$;
revoke all on function privat.ist_mitglied() from public;
grant execute on function privat.ist_mitglied() to authenticated;

-- Zählt die Version hoch. So merkt die App, wenn zwei Geräte dasselbe ändern.
create function privat.version_hochzaehlen() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.geaendert_am := now();
  if tg_table_name = 'eintraege' then
    new.geaendert_von := auth.uid();
  end if;
  return new;
end;
$$;
revoke all on function privat.version_hochzaehlen() from public;

create trigger tresor_version before update on public.tresor
  for each row execute function privat.version_hochzaehlen();
create trigger eintraege_version before update on public.eintraege
  for each row execute function privat.version_hochzaehlen();

-- ---------- Rechte: erst alles weg, dann gezielt vergeben ----------
-- Funktioniert unabhängig von "Grant API access to new tables automatically".

revoke all on public.mitglieder, public.tresor, public.eintraege from anon, authenticated;
grant usage on schema public to authenticated;

grant select on public.mitglieder to authenticated;

grant select on public.tresor to authenticated;
grant insert (id, huellen), update (huellen) on public.tresor to authenticated;

grant select, delete on public.eintraege to authenticated;
grant insert (id, iv, daten), update (iv, daten) on public.eintraege to authenticated;

-- ---------- Row Level Security ----------

alter table public.mitglieder enable row level security;
alter table public.tresor     enable row level security;
alter table public.eintraege  enable row level security;

create policy "Mitglieder lesen" on public.mitglieder
  for select to authenticated using ((select privat.ist_mitglied()));

create policy "Tresor lesen" on public.tresor
  for select to authenticated using ((select privat.ist_mitglied()));
create policy "Tresor anlegen" on public.tresor
  for insert to authenticated with check ((select privat.ist_mitglied()));
create policy "Tresor ändern" on public.tresor
  for update to authenticated using ((select privat.ist_mitglied())) with check ((select privat.ist_mitglied()));

create policy "Einträge lesen" on public.eintraege
  for select to authenticated using ((select privat.ist_mitglied()));
create policy "Einträge anlegen" on public.eintraege
  for insert to authenticated with check ((select privat.ist_mitglied()));
create policy "Einträge ändern" on public.eintraege
  for update to authenticated using ((select privat.ist_mitglied())) with check ((select privat.ist_mitglied()));
create policy "Einträge löschen" on public.eintraege
  for delete to authenticated using ((select privat.ist_mitglied()));

commit;

-- Die Daten-API soll die neuen Tabellen sofort kennen.
notify pgrst, 'reload schema';
