-- Server-side collection query: scope + search + filters + sort + pagination
-- inside Postgres (the whole point of the migration: one page crosses the wire).
-- Callable ONLY by service_role (the hr-api Edge Function). anon/authenticated
-- get no execute grant and RLS denies direct table access.
-- p_scope: {"mode":"all"} | {"mode":"employee","employee_id":"..","department":".."}
--          | {"mode":"branch_department","branch":"..","department":".."}
-- p_req:   {page,page_size,search,filters:{col:val|{ne}|{in:[]}},sort:{field,dir},
--           fields:[..],export_all:bool,include_deleted:bool}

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

create or replace function public.hr_collection_query(p_table text, p_scope jsonb, p_req jsonb)
returns jsonb language plpgsql stable as $$
declare
  allowed text[] := array['employees','dependents','contracts','iqamas','work_permits','passports',
    'gov_tasks','gosi_app','medical_app','attendance','leave_requests','overtime','payroll_items',
    'loans','eosb_settlements','disciplinary_cases','evaluations','nitaqat_app','documents','alerts',
    'users','audit_log','settings','whatsapp_log','mailbox','employee_requests','custody','employee_movements'];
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

create or replace function public.hr_collection_counts(p_tables text[], p_scope jsonb)
returns jsonb language plpgsql stable as $$
declare t text; n bigint; out jsonb := '{}'::jsonb;
begin
  foreach t in array p_tables loop
    begin
      execute format('select count(*) from public.%I t where %s', t,
        public.hr_scope_where(t, p_scope)) into n;
      out := out || jsonb_build_object(t, n);
    exception when others then
      out := out || jsonb_build_object(t, 0);
    end;
  end loop;
  return out;
end $$;

revoke all on function public.hr_scope_where(text,jsonb) from public, anon, authenticated;
revoke all on function public.hr_collection_query(text,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.hr_collection_counts(text[],jsonb) from public, anon, authenticated;
grant execute on function public.hr_scope_where(text,jsonb) to service_role;
grant execute on function public.hr_collection_query(text,jsonb,jsonb) to service_role;
grant execute on function public.hr_collection_counts(text[],jsonb) to service_role;
