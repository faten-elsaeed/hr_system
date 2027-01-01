-- المرحلة الرابعة والأخيرة من إعادة الهيكلة (2027-01-01): نواقص المدارس —
-- التقويم المدرسي، الجدول الدراسي، المكافآت والخصومات، المهام، القرارات
-- الإدارية، التعاميم وقراءاتها، وتعديلات رصيد الإجازة الموثقة.
-- رصيد الإجازة نفسه محسوب لا مخزن: سياسة annual_leave_days في settings
-- (افتراضي 21) + تعديلات السنة - إجازات سنوية معتمدة في السنة.

create table if not exists public.school_calendar (
  id text primary key,
  title text not null,
  event_type text not null default 'أخرى',
  start_date date,
  end_date date,
  branch_id text,
  notes text,
  status text not null default 'نشط',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_school_calendar_dates on public.school_calendar (start_date, end_date);
create index if not exists idx_school_calendar_branch on public.school_calendar (branch_id);
alter table public.school_calendar enable row level security;
grant all privileges on public.school_calendar to service_role;

create table if not exists public.teacher_schedule (
  id text primary key,
  employee_id text not null,
  weekday text not null,
  period_no integer,
  start_time time,
  end_time time,
  subject text,
  class_name text,
  branch_id text,
  notes text,
  status text not null default 'نشط',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_teacher_schedule_employee on public.teacher_schedule (employee_id, weekday, period_no);
create index if not exists idx_teacher_schedule_branch on public.teacher_schedule (branch_id);
alter table public.teacher_schedule enable row level security;
grant all privileges on public.teacher_schedule to service_role;

-- مكافأة/خصم معتمد يدخل مسير شهر الاستحقاق مرة واحدة: عند التوليد يُربط
-- بـ payroll_id وتتحول حالته إلى «دخل المسير» فلا يدخل ثانية.
create table if not exists public.bonus_deductions (
  id text primary key,
  employee_id text not null,
  kind text not null default 'مكافأة',
  amount numeric not null default 0,
  period text,
  reason text,
  approved_by text,
  payroll_id text,
  status text not null default 'مسودة',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_bonus_deductions_employee on public.bonus_deductions (employee_id, period, status);
alter table public.bonus_deductions enable row level security;
grant all privileges on public.bonus_deductions to service_role;

-- employee_id هو المسند إليه (للنطاق)، وحالة «متأخرة» تُحسب من موعد
-- الاستحقاق ولا تُخزن.
create table if not exists public.tasks (
  id text primary key,
  title text not null,
  description text,
  employee_id text not null,
  assigned_by_employee_id text,
  assigned_by text,
  priority text not null default 'متوسطة',
  due_date date,
  branch_id text,
  completed_at timestamptz,
  status text not null default 'جديدة',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_tasks_employee on public.tasks (employee_id, status, due_date);
create index if not exists idx_tasks_branch on public.tasks (branch_id);
alter table public.tasks enable row level security;
grant all privileges on public.tasks to service_role;

create table if not exists public.admin_decisions (
  id text primary key,
  decision_no text,
  title text not null,
  body text,
  effective_date date,
  issued_by text,
  status text not null default 'ساري',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_admin_decisions_effective on public.admin_decisions (effective_date);
alter table public.admin_decisions enable row level security;
grant all privileges on public.admin_decisions to service_role;

create table if not exists public.circulars (
  id text primary key,
  title text not null,
  body text,
  audience text not null default 'الكل',
  branch_id text,
  department text,
  published_at date,
  status text not null default 'منشور',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_circulars_published on public.circulars (published_at);
create index if not exists idx_circulars_branch on public.circulars (branch_id);
alter table public.circulars enable row level security;
grant all privileges on public.circulars to service_role;

create table if not exists public.circular_reads (
  id text primary key,
  circular_id text not null,
  employee_id text not null,
  read_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists uq_circular_reads_pair
  on public.circular_reads (circular_id, employee_id) where deleted_at is null;
create index if not exists idx_circular_reads_employee on public.circular_reads (employee_id);
alter table public.circular_reads enable row level security;
grant all privileges on public.circular_reads to service_role;

-- تعديل يدوي موثق على رصيد سنة معينة (أيام موجبة إضافة وسالبة خصم).
create table if not exists public.leave_balance_adjustments (
  id text primary key,
  employee_id text not null,
  year integer not null,
  days numeric not null default 0,
  reason text,
  created_by text,
  status text not null default 'نشط',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_leave_adj_employee on public.leave_balance_adjustments (employee_id, year);
alter table public.leave_balance_adjustments enable row level security;
grant all privileges on public.leave_balance_adjustments to service_role;

-- سياسة الإجازة السنوية الافتراضية (قابلة للتعديل من الإعدادات والقواعد).
insert into public.settings (id, key, value, description, updated_at)
select 'setting-annual-leave-days', 'annual_leave_days', '21',
       'أيام الإجازة السنوية المستحقة لكل موظف في السنة', now()
where not exists (select 1 from public.settings
                   where key = 'annual_leave_days' and deleted_at is null);

-- نطاق الموظف لخطوات الاعتماد: خطوات طلباته + الخطوات المنتظرة اعتماده.
create or replace function public.hr_scope_where(p_table text, p_scope jsonb)
returns text language plpgsql stable as $$
declare
  has_emp boolean; has_del boolean; mode text := coalesce(p_scope->>'mode','all');
  w text := 'true';
begin
  select exists(select 1 from information_schema.columns
    where table_schema='public' and table_name=p_table and column_name='employee_id'),
         exists(select 1 from information_schema.columns
    where table_schema='public' and table_name=p_table and column_name='deleted_at')
    into has_emp, has_del;
  if has_del and not coalesce((p_scope->>'include_deleted')::boolean,false) then
    w := w || ' and t.deleted_at is null';
  end if;
  if mode = 'employee' then
    if p_table = 'employees' then
      w := w || format(' and t.id = %L', p_scope->>'employee_id');
    elsif p_table = 'mailbox' then
      w := w || format(
        ' and (t.sender_employee_id = %L or t.employee_id = %L or t.recipient_type = ''all'''
        ' or (t.recipient_type = ''department'' and t.department = %L))',
        p_scope->>'employee_id', p_scope->>'employee_id', coalesce(p_scope->>'department',''));
    elsif p_table = 'circulars' then
      w := w || format(
        ' and (t.audience = ''الكل'' or t.audience is null or t.audience = '''''
        ' or (t.audience = ''فرع'' and t.branch_id = %L)'
        ' or (t.audience = ''قسم'' and t.department = %L))',
        coalesce(p_scope->>'branch_id',''), coalesce(p_scope->>'department',''));
    elsif p_table in ('school_calendar','admin_decisions') then
      null; -- التقويم المدرسي والقرارات الإدارية ظاهرة لكل الموظفين
    elsif p_table = 'approval_steps' then
      w := w || format(' and (t.employee_id = %L or t.approver_employee_id = %L)',
        p_scope->>'employee_id', p_scope->>'employee_id');
    elsif p_table = 'settings' then
      null; -- settings key filtering happens in the Edge Function (public keys only)
    elsif has_emp then
      w := w || format(' and t.employee_id = %L', p_scope->>'employee_id');
    end if;
  elsif mode = 'branch_department' then
    if p_table = 'employees' then
      if coalesce(p_scope->>'branch','الكل') <> 'الكل' then
        w := w || format(' and t.branch = %L', p_scope->>'branch');
      end if;
      if coalesce(p_scope->>'department','الكل') <> 'الكل' then
        w := w || format(' and t.department = %L', p_scope->>'department');
      end if;
    elsif has_emp then
      w := w || format(
        ' and (t.employee_id is null or t.employee_id = '''' or t.employee_id in'
        ' (select e.id from public.employees e where e.deleted_at is null'
        '  and (%L = ''الكل'' or e.branch = %L) and (%L = ''الكل'' or e.department = %L)))',
        coalesce(p_scope->>'branch','الكل'), coalesce(p_scope->>'branch','الكل'),
        coalesce(p_scope->>'department','الكل'), coalesce(p_scope->>'department','الكل'));
    end if;
  end if;
  return w;
end $$;


-- إضافة جداول المرحلة الرابعة لقائمة الاستعلام المسموحة.
create or replace function public.hr_collection_query(p_table text, p_scope jsonb, p_req jsonb)
returns jsonb language plpgsql stable as $$
declare
  allowed text[] := array['employees','dependents','contracts','iqamas','work_permits','passports',
    'gov_tasks','gosi_app','medical_app','attendance','leave_requests','overtime','payroll_items',
    'loans','eosb_settlements','disciplinary_cases','evaluations','nitaqat_app','documents','alerts',
    'users','audit_log','branches','settings','whatsapp_log','mailbox','employee_requests','custody','employee_movements',
    'approval_chains','approval_steps','delegations',
    'school_calendar','teacher_schedule','bonus_deductions','tasks','admin_decisions',
    'circulars','circular_reads','leave_balance_adjustments'];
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

  -- filters: exact / ne / in / gte / lte on whitelisted columns, compared as text
  if jsonb_typeof(p_req->'filters') = 'object' then
    for k, v in select * from jsonb_each(p_req->'filters') loop
      if k = 'status' and status_col is not null then k := status_col; end if;
      if not (k = any(cols)) then continue; end if;
      if v is null or v = '""'::jsonb then continue; end if;
      if jsonb_typeof(v) = 'object' and v ? 'ne' then
        filter_w := filter_w || format(' and coalesce(t.%I::text,'''') <> %L', k, v->>'ne');
      elsif jsonb_typeof(v) = 'object' and jsonb_typeof(v->'in') = 'array' then
        filter_w := filter_w || format(' and coalesce(t.%I::text,'''') in (select jsonb_array_elements_text(%L::jsonb))', k, (v->'in')::text);
      elsif jsonb_typeof(v) = 'object' and (v ? 'gte' or v ? 'lte') then
        if v ? 'gte' then
          filter_w := filter_w || format(' and coalesce(t.%I::text,'''') >= %L', k, v->>'gte');
        end if;
        if v ? 'lte' then
          filter_w := filter_w || format(' and coalesce(t.%I::text,'''') <= %L', k, v->>'lte');
        end if;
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
