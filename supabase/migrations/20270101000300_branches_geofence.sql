-- المرحلة الأولى من إعادة الهيكلة (2027-01-01): الفروع والمواقع والبصمة بالنطاق.
-- جدول branches موجود من المخطط الأصلي؛ هنا نوسّعه بدل إنشائه من الصفر.
alter table public.branches add column if not exists code text;
alter table public.branches add column if not exists latitude numeric(10,7);
alter table public.branches add column if not exists longitude numeric(10,7);
alter table public.branches add column if not exists geofence_radius_m integer not null default 200;
alter table public.branches add column if not exists manager_employee_id text;
alter table public.branches add column if not exists hr_employee_id text;
alter table public.branches add column if not exists phone text;
alter table public.branches add column if not exists deleted_at timestamptz;
create index if not exists idx_branches_code on public.branches (code);
create index if not exists idx_branches_manager on public.branches (manager_employee_id);
create index if not exists idx_branches_hr on public.branches (hr_employee_id);
alter table public.branches enable row level security;
-- بلا سياسات anon/authenticated؛ service_role فقط (منح صريح احتياطًا).
grant all privileges on public.branches to service_role;

-- ربط الموظف بفرع ومدير مباشر حقيقيين، مع إبقاء branch/manager النصيين للتوافق
-- (النطاق والفلاتر القديمة تعتمد عليهما، والخادم يزامنهما من المعرفات).
alter table public.employees add column if not exists branch_id text;
alter table public.employees add column if not exists manager_id text;
create index if not exists idx_employees_branch_id on public.employees (branch_id);
create index if not exists idx_employees_manager_id on public.employees (manager_id);

-- موقع البصمة على سجل الحضور نفسه.
alter table public.attendance add column if not exists latitude numeric(10,7);
alter table public.attendance add column if not exists longitude numeric(10,7);
alter table public.attendance add column if not exists distance_m integer;
alter table public.attendance add column if not exists branch_id text;
alter table public.attendance add column if not exists location_status text;
create index if not exists idx_attendance_branch_id on public.attendance (branch_id);

-- محاولات البصمة المرفوضة (خارج النطاق) للمراجعة، لا تدخل الحضور.
create table if not exists public.attendance_attempts (
  id text primary key,
  employee_id text,
  attempted_at timestamptz not null default now(),
  kind text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  distance_m integer,
  branch_id text,
  reason text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_attendance_attempts_employee on public.attendance_attempts (employee_id);
create index if not exists idx_attendance_attempts_attempted on public.attendance_attempts (attempted_at);
alter table public.attendance_attempts enable row level security;
grant all privileges on public.attendance_attempts to service_role;

-- إضافة branches لقائمة جداول استعلام المجموعات المسموحة (نفس الدالة حرفيًا).
create or replace function public.hr_collection_query(p_table text, p_scope jsonb, p_req jsonb)
returns jsonb language plpgsql stable as $$
declare
  allowed text[] := array['employees','dependents','contracts','iqamas','work_permits','passports',
    'gov_tasks','gosi_app','medical_app','attendance','leave_requests','overtime','payroll_items',
    'loans','eosb_settlements','disciplinary_cases','evaluations','nitaqat_app','documents','alerts',
    'users','audit_log','branches','settings','whatsapp_log','mailbox','employee_requests','custody','employee_movements'];
  cols text[]; coltypes jsonb; scope_w text; filter_w text := ''; k text; v jsonb;
  search_q text := lower(trim(coalesce(p_req->>'search','')));
  sort_field text := coalesce(p_req->'sort'->>'field','');
  sort_dir text := case when p_req->'sort'->>'dir' = 'desc' then 'desc' else 'asc' end;
  order_expr text := 't.id asc';
  page_size int := least(200, greatest(1, coalesce((p_req->>'page_size')::int, 25)));
  page int := greatest(1, coalesce((p_req->>'page')::int, 1));
  total bigint; pages int; rows_json jsonb; facets jsonb; has_emp boolean; status_col text;
  limit_n int; offset_n int;
begin
  if not (p_table = any(allowed)) then raise exception 'قسم غير معروف'; end if;
  select array_agg(column_name), jsonb_object_agg(column_name, data_type)
    into cols, coltypes
    from information_schema.columns where table_schema='public' and table_name=p_table;
  has_emp := 'employee_id' = any(cols);
  status_col := case when 'status' = any(cols) then 'status'
                     when 'employment_status' = any(cols) then 'employment_status' end;
  scope_w := public.hr_scope_where(p_table, p_scope);

  -- filters: exact / ne / in on whitelisted columns, compared as text (contract parity)
  if jsonb_typeof(p_req->'filters') = 'object' then
    for k, v in select * from jsonb_each(p_req->'filters') loop
      if k = 'status' and status_col is not null then k := status_col; end if;
      if not (k = any(cols)) then continue; end if;
      if v is null or v = '""'::jsonb then continue; end if;
      if jsonb_typeof(v) = 'object' and v ? 'ne' then
        filter_w := filter_w || format(' and coalesce(t.%I::text,'''') <> %L', k, v->>'ne');
      elsif jsonb_typeof(v) = 'object' and jsonb_typeof(v->'in') = 'array' then
        filter_w := filter_w || format(' and coalesce(t.%I::text,'''') in (select jsonb_array_elements_text(%L::jsonb))', k, (v->'in')::text);
      elsif jsonb_typeof(v) <> 'object' then
        filter_w := filter_w || format(' and coalesce(t.%I::text,'''') = %L', k, v#>>'{}');
      end if;
    end loop;
  end if;
  if search_q <> '' then
    filter_w := filter_w || format(' and lower(to_jsonb(t)::text) like %L',
      '%' || replace(replace(search_q,'%','\%'),'_','\_') || '%');
  end if;
  if sort_field <> '' and sort_field = any(cols) then
    if coltypes->>sort_field in ('numeric','integer','bigint','double precision','date','timestamp with time zone') then
      order_expr := format('t.%I %s nulls last, t.id asc', sort_field, sort_dir);
    else
      order_expr := format('lower(coalesce(t.%I::text,'''')) %s, t.id asc', sort_field, sort_dir);
    end if;
  end if;

  execute format('select count(*) from public.%I t where %s %s', p_table, scope_w, filter_w) into total;
  if coalesce((p_req->>'export_all')::boolean,false) then
    limit_n := 10000; offset_n := 0; page := 1; pages := 1;
    page_size := least(total,10000)::int;
  else
    pages := greatest(1, ceil(total::numeric / page_size)::int);
    page := least(page, pages);
    limit_n := page_size; offset_n := (page-1)*page_size;
  end if;

  execute format(
    'select coalesce(jsonb_agg(r order by ord), ''[]''::jsonb) from ('
    ' select (to_jsonb(t) %s) as r, row_number() over (order by %s) as ord'
    ' from public.%I t %s where %s %s order by %s limit %s offset %s) s',
    case when has_emp and p_table <> 'employees'
         then '|| jsonb_build_object(''employee_name'', coalesce(e.name_ar,''''))' else '' end,
    order_expr, p_table,
    case when has_emp and p_table <> 'employees'
         then 'left join public.employees e on e.id = t.employee_id' else '' end,
    scope_w, filter_w, order_expr, limit_n, offset_n)
    into rows_json;

  if status_col is not null then
    execute format(
      'select coalesce(jsonb_agg(distinct coalesce(t.%I::text,'''')), ''[]''::jsonb)'
      ' from public.%I t where %s and coalesce(t.%I::text,'''') <> ''''',
      status_col, p_table, scope_w, status_col) into facets;
  else
    facets := '[]'::jsonb;
  end if;

  return jsonb_build_object('rows', rows_json, 'total', total, 'page', page,
    'pages', pages, 'page_size', page_size,
    'facets', jsonb_build_object('status', facets),
    'export_all', coalesce((p_req->>'export_all')::boolean,false));
end $$;

