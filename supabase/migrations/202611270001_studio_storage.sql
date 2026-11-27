insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('model-files', 'model-files', true, 20971520, array['application/json']),
  ('model-previews', 'model-previews', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "Public can view model files"
  on storage.objects for select to anon, authenticated
  using (bucket_id in ('model-files', 'model-previews'));

create policy "Users upload model files to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('model-files', 'model-previews')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users manage their own model files"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('model-files', 'model-previews')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
