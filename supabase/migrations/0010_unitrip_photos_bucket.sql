-- Fotos de sites cujos links expiram (Google Sites, Facebook/Instagram): a Edge Function
-- unitrip-research guarda uma cópia aqui e o hotel aponta para ela.
-- Bucket público só para leitura pelo link: sem políticas em storage.objects, ninguém lista,
-- envia nem apaga arquivos pelo app; só a Edge Function (chave de serviço) grava.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('unitrip-photos', 'unitrip-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do nothing;
