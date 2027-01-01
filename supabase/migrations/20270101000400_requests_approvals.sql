-- المرحلة الثالثة من إعادة الهيكلة (2027-01-01): صندوق الطلبات الموحد
-- والاعتمادات متعددة الخطوات القابلة للضبط من الإعدادات.

-- توسيع طلبات الموظفين: رقم طلب فريد، فرع، حالة اعتماد وخطوة حالية،
-- وحمولة نوعية (تواريخ إجازة/وقت إذن/مبلغ سلفة) في payload.
alter table public.employee_requests add column if not exists request_no text;
alter table public.employee_requests add column if not exists branch_id text;
alter table public.employee_requests add column if not exists current_step integer;
alter table public.employee_requests add column if not exists approval_status text;
alter table public.employee_requests add column if not exists submitted_at timestamptz;
alter table public.employee_requests add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.employee_requests add column if not exists applied_record_id text;
alter table public.employee_requests add column if not exists applied_at timestamptz;

create sequence if not exists public.hr_request_no_seq;
-- رقم الطلب يولّده الخادم/قاعدة البيانات فقط، لا العميل.
alter table public.employee_requests
  alter column request_no set default
  ('REQ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.hr_request_no_seq')::text, 6, '0'));
update public.employee_requests
   set request_no = 'REQ-' || to_char(coalesce(created_at, now()), 'YYYY') || '-' ||
       lpad(nextval('public.hr_request_no_seq')::text, 6, '0')
 where request_no is null;
create unique index if not exists uq_employee_requests_request_no
  on public.employee_requests (request_no) where request_no is not null;
create index if not exists idx_employee_requests_branch on public.employee_requests (branch_id);
create index if not exists idx_employee_requests_approval on public.employee_requests (approval_status);
create index if not exists idx_employee_requests_submitted on public.employee_requests (submitted_at);

-- تعبئة رجعية للطلبات القائمة (بيانات اختبار/قديمة) دون كسر حالاتها.
update public.employee_requests r
   set branch_id = e.branch_id
  from public.employees e
 where e.id = r.employee_id and r.branch_id is null;
update public.employee_requests
   set submitted_at = coalesce(submitted_at, created_at, now()),
       approval_status = coalesce(approval_status,
         case when status = 'معتمد' or status = 'مكتمل' then 'معتمد'
              when status = 'مرفوض' then 'مرفوض'
              else 'بانتظار الاعتماد' end);

-- سلاسل الاعتماد: سلسلة واحدة لكل نوع طلب، خطواتها JSON مرتبة:
-- [{"type":"manager|branch_manager|hr|general_manager|specific",
--   "employee_id":"... (specific فقط)","title":"عنوان اختياري"}]
create table if not exists public.approval_chains (
  id text primary key,
  request_type text not null,
  steps jsonb not null default '[]'::jsonb,
  status text not null default 'نشط',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists uq_approval_chains_type
  on public.approval_chains (request_type) where deleted_at is null;
alter table public.approval_chains enable row level security;
grant all privileges on public.approval_chains to service_role;

-- خطوات اعتماد كل طلب بعد حلّها لموظفين فعليين وقت الإنشاء.
-- employee_id هو صاحب الطلب (للنطاق)، وapprover_employee_id من عنده الخطوة.
create table if not exists public.approval_steps (
  id text primary key,
  request_id text not null,
  employee_id text,
  step_order integer not null,
  step_type text,
  approver_employee_id text,
  approver_role_label text,
  status text not null default 'بانتظار',
  acted_at timestamptz,
  comment text,
  skip_reason text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_approval_steps_request on public.approval_steps (request_id, step_order);
create index if not exists idx_approval_steps_approver on public.approval_steps (approver_employee_id, status);
create index if not exists idx_approval_steps_employee on public.approval_steps (employee_id);
alter table public.approval_steps enable row level security;
grant all privileges on public.approval_steps to service_role;

-- التفويض المؤقت: طلبات الاعتماد التي عند موظف تتحول لبديله في الفترة.
create table if not exists public.delegations (
  id text primary key,
  employee_id text not null,
  delegate_employee_id text not null,
  from_date date,
  to_date date,
  reason text,
  status text not null default 'نشط',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_delegations_employee on public.delegations (employee_id, status);
alter table public.delegations enable row level security;
grant all privileges on public.delegations to service_role;

-- بذرة السلاسل الافتراضية (قابلة للتعديل من إعدادات الاعتمادات).
insert into public.approval_chains (id, request_type, steps, status, created_at, updated_at) values
  ('chain-leave', 'إجازة', '[{"type":"manager"},{"type":"hr"}]'::jsonb, 'نشط', now(), now()),
  ('chain-permission', 'إذن', '[{"type":"manager"}]'::jsonb, 'نشط', now(), now()),
  ('chain-missed-punch', 'فقدان بصمة', '[{"type":"manager"}]'::jsonb, 'نشط', now(), now()),
  ('chain-loan', 'سلفة', '[{"type":"manager"},{"type":"general_manager"}]'::jsonb, 'نشط', now(), now()),
  ('chain-document', 'مستند', '[{"type":"hr"}]'::jsonb, 'نشط', now(), now()),
  ('chain-data', 'تعديل بيانات', '[{"type":"hr"}]'::jsonb, 'نشط', now(), now()),
  ('chain-custody', 'عهدة', '[{"type":"hr"}]'::jsonb, 'نشط', now(), now()),
  ('chain-complaint', 'شكوى', '[{"type":"hr"}]'::jsonb, 'نشط', now(), now()),
  ('chain-resignation', 'استقالة', '[{"type":"manager"},{"type":"hr"}]'::jsonb, 'نشط', now(), now()),
  ('chain-other', 'أخرى', '[{"type":"hr"}]'::jsonb, 'نشط', now(), now())
on conflict (id) do nothing;

-- قيمة الإعدادات نصية من الآن (كانت رقمية من عهد الشيت، وerror_alert_email
-- ومعرف المدير العام نصوص).
alter table public.settings alter column value type text using value::text;

-- المدير العام: يُضبط من الإعدادات بمفتاح general_manager_employee_id،
-- وإن لم يُضبط يتحل من أعلى شجرة صاحب الطلب (انظر approvals.ts).
insert into public.settings (id, key, value, description, updated_at)
select 'setting-general-manager', 'general_manager_employee_id', '',
       'معرف موظف المدير العام لخطوات الاعتماد؛ فارغ يعني أعلى الشجرة', now()
where not exists (select 1 from public.settings
                   where key = 'general_manager_employee_id' and deleted_at is null);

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

-- إضافة جداول الاعتماد لقائمة الاستعلام المسموحة + فلترة نطاق تاريخ
-- (filters: {"submitted_at":{"gte":"...","lte":"..."}}) لصندوق الطلبات.
create or replace function public.hr_collection_query(p_table text, p_scope jsonb, p_req jsonb)
returns jsonb language plpgsql stable as $$
declare
  allowed text[] := array['employees','dependents','contracts','iqamas','work_permits','passports',
    'gov_tasks','gosi_app','medical_app','attendance','leave_requests','overtime','payroll_items',
    'loans','eosb_settlements','disciplinary_cases','evaluations','nitaqat_app','documents','alerts',
    'users','audit_log','branches','settings','whatsapp_log','mailbox','employee_requests','custody','employee_movements',
    'approval_chains','approval_steps','delegations'];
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
