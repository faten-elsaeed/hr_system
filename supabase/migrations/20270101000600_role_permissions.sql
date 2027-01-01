-- نظام الصلاحيات الكامل: صلاحيات كل دور قابلة للتعديل من الواجهة
-- وتُحفظ هنا؛ بلا صف لدور تسري بذرة الكود الحالية كما هي دون تغيير سلوك.
create table if not exists public.role_permissions (
  role text primary key,
  permissions jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.role_permissions enable row level security;
-- لا سياسات anon/authenticated: الوصول عبر Edge Function بـ service_role فقط.
grant select, insert, update, delete on public.role_permissions to service_role;
