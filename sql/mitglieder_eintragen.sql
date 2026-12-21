-- Schaltet Robert und Nadja frei. Nach 001 ausführen, wenn beide Konten unter
-- Authentication > Users angelegt sind.
-- Die beiden Beispiel-Adressen NUR im SQL-Editor ersetzen, nie hier im öffentlichen Repo.

insert into public.mitglieder (user_id, name)
select id, case lower(email) when lower('robert@example.com') then 'Robert' else 'Nadja' end
from auth.users
where lower(email) in (lower('robert@example.com'), lower('nadja@example.com'))
on conflict (user_id) do nothing;

-- Kontrolle: Hier müssen genau zwei Zeilen stehen, Robert und Nadja.
select name, angelegt_am from public.mitglieder order by name;
