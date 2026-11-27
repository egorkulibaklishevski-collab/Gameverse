alter table public.profiles
  add column if not exists language_preference text not null default 'auto'
  check (language_preference in ('auto', 'ru', 'uk', 'en', 'pl', 'de', 'fr', 'es', 'pt', 'tr', 'ja', 'ko', 'zh'));

grant update (language_preference) on public.profiles to authenticated;
