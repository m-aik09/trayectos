-- Trayectos: tablas para sincronizar rutas entre dispositivos.
-- Pegar completo en Supabase → SQL Editor → Run (en un proyecto nuevo, solo para Trayectos).
-- Se puede volver a ejecutar sin perder datos.
--
-- Cada fila guarda los datos de la app en `datos` (jsonb) para que la app pueda agregar campos
-- sin cambiar las tablas. Las fotos NO se suben: se quedan en el dispositivo donde se tomaron.

-- Regla de "gana el último cambio": si llega un cambio más viejo que el guardado, se ignora.
-- Además marca la hora del servidor en `actualizado_en`, que es lo que usan los demás
-- dispositivos para saber qué cambió desde su última sincronización.
create or replace function public.trayectos_ultimo_gana()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.modificado_en < old.modificado_en then
      return null;
    end if;
    -- Una fila no puede cambiar de dueño.
    new.user_id := old.user_id;
  end if;
  new.actualizado_en := now();
  return new;
end;
$$;

-- ---------- Rutas ----------
create table if not exists public.rutas (
  uid uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  datos jsonb not null,
  modificado_en timestamptz not null,
  actualizado_en timestamptz not null default now(),
  borrado_en timestamptz
);
create index if not exists rutas_usuario_actualizado on public.rutas (user_id, actualizado_en);

-- ---------- Paradas ----------
create table if not exists public.paradas (
  uid uuid primary key,
  ruta_uid uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  datos jsonb not null,
  modificado_en timestamptz not null,
  actualizado_en timestamptz not null default now(),
  borrado_en timestamptz
);
create index if not exists paradas_usuario_actualizado on public.paradas (user_id, actualizado_en);
create index if not exists paradas_ruta on public.paradas (ruta_uid);

-- ---------- Ubicaciones aprendidas (dirección → punto en el mapa) ----------
create table if not exists public.ubicaciones (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  clave text not null,
  datos jsonb not null,
  modificado_en timestamptz not null,
  actualizado_en timestamptz not null default now(),
  primary key (user_id, clave)
);
create index if not exists ubicaciones_usuario_actualizado on public.ubicaciones (user_id, actualizado_en);

-- ---------- Disparadores ----------
drop trigger if exists rutas_ultimo_gana on public.rutas;
create trigger rutas_ultimo_gana before insert or update on public.rutas
  for each row execute function public.trayectos_ultimo_gana();

drop trigger if exists paradas_ultimo_gana on public.paradas;
create trigger paradas_ultimo_gana before insert or update on public.paradas
  for each row execute function public.trayectos_ultimo_gana();

drop trigger if exists ubicaciones_ultimo_gana on public.ubicaciones;
create trigger ubicaciones_ultimo_gana before insert or update on public.ubicaciones
  for each row execute function public.trayectos_ultimo_gana();

-- ---------- Seguridad: cada cuenta solo ve y cambia lo suyo ----------
alter table public.rutas enable row level security;
alter table public.paradas enable row level security;
alter table public.ubicaciones enable row level security;

drop policy if exists "rutas propias" on public.rutas;
create policy "rutas propias" on public.rutas for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "paradas propias" on public.paradas;
create policy "paradas propias" on public.paradas for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "ubicaciones propias" on public.ubicaciones;
create policy "ubicaciones propias" on public.ubicaciones for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Sin acceso para visitantes sin sesión.
revoke all on public.rutas, public.paradas, public.ubicaciones from anon;
grant select, insert, update on public.rutas, public.paradas, public.ubicaciones to authenticated;
