-- Remove the fingerprint-device integration. Attendance is location punch
-- (mobilePunch) or manual entry only. Historical attendance rows are kept;
-- only device-sync metadata, device employee numbers, tokens, and device
-- settings are removed.
-- Apply AFTER redeploying the hr-api Edge Function that no longer references
-- these columns/table (the old function would fail backups once columns drop).

drop table if exists public.fingerprint_tokens;

alter table public.employees
  drop column if exists device_user_id,
  drop column if exists fingerprint_id;

alter table public.attendance
  drop column if exists external_id,
  drop column if exists fingerprint_id,
  drop column if exists synced_at;

delete from public.settings
where key in (
  'fingerprint_ip',
  'fingerprint_port',
  'fingerprint_last_sync',
  'fingerprint_agent_token'
);
