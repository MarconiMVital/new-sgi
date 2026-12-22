-- Casos de integração locais. O rollback também remove os jobs da fila sintética.
begin;
set local plpgsql.check_asserts=on;
do $test$
declare
  actor uuid:=gen_random_uuid(); provider uuid:=gen_random_uuid();
  org_a uuid:=gen_random_uuid(); org_b uuid:=gen_random_uuid();
  clock_at timestamptz:=clock_timestamp(); usage jsonb; n bigint;
  warning_job uuid; critical_job uuid; rows jsonb;
  expected text; did_fail boolean;
begin
  assert not has_function_privilege('sgi_auth_login','sgi.record_storage_usage(timestamptz,bigint,bigint,jsonb)','EXECUTE');
  assert not has_function_privilege('anon','public.sgi_claim_platform_delivery(uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','sgi.platform_usage(uuid,uuid,uuid)','EXECUTE');
  assert not has_table_privilege('sgi_auth_login','sgi.platform_deliveries','SELECT');
  assert has_function_privilege('service_role','public.sgi_claim_platform_delivery(uuid)','EXECUTE');

  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@sgi.example',now());
  insert into sgi.identities(subject) values(actor);
  insert into sgi.platform_principals(subject) values(actor);
  insert into auth.sessions(id,user_id,created_at,updated_at) values(provider,actor,now(),now());
  insert into sgi.sessions(provider_session_id,subject,role,credential_version,otp_verified_at,handle_digest)
  values(provider,actor,'platform',1,now(),gen_random_uuid()::text);
  insert into sgi.companies(id,company_code,name,status) values
    (org_a,upper(substr(org_a::text,1,8)),'Teste A','suspended'),
    (org_b,upper(substr(org_b::text,1,8)),'Teste B','active');
  usage:=sgi.platform_usage(provider,actor,org_a);
  assert usage->>'total_bytes' is null;
  foreach n in array array[699,700,849,850,949,950] loop
    clock_at:=clock_at+interval '1 second';
    rows:=jsonb_build_array(
      jsonb_build_object('org_id',org_a,'category','reports','total_bytes',n-300,'file_count',1),
      jsonb_build_object('org_id',org_b,'category','reports','total_bytes',300,'file_count',3));
    perform sgi.record_storage_usage(clock_at,n,1000,rows);
    perform sgi.record_storage_usage(clock_at,n,1000,rows);
    expected:=case when n<700 then 'normal' when n<850 then 'info' when n<950 then 'warning' else 'critical' end;
    usage:=sgi.platform_usage(provider,actor,org_a);
    assert usage->>'level'=expected and (usage->>'total_bytes')::bigint=n-300;
    assert usage#>>'{categories,0,file_count}'='1' and jsonb_array_length(usage->'categories')=1;
    assert usage->>'resource_used_bytes'=n::text and usage->>'resource_scope'='shared';
    assert not (usage#>'{categories,0}') ?| array['id','path','org_id','url','name'];
  end loop;
  assert (select count(*) from sgi.capacity_occurrences where measured_at>now())=3;
  assert (select count(*) from sgi.platform_deliveries where subject=actor and kind='capacity')=2;
  select id into warning_job from sgi.platform_deliveries where subject=actor and event_id in
    (select o.id from sgi.capacity_occurrences o join sgi.storage_measurements m using(measured_at) where m.level='warning');
  assert exists(select from public.sgi_claim_platform_delivery(warning_job) where level='warning' and company_code is null);
  perform public.sgi_finish_platform_delivery(warning_job,'uncertain',null);
  assert not exists(select from public.sgi_claim_platform_delivery(warning_job));
  perform sgi.reconcile_platform_delivery(warning_job,false,'ensaio-sem-submissao');
  perform sgi.retry_capacity_delivery(warning_job);
  assert exists(select from public.sgi_claim_platform_delivery(warning_job));
  perform public.sgi_finish_platform_delivery(warning_job,'retry',null);
  assert not exists(select from public.sgi_claim_platform_delivery(warning_job));
  perform sgi.record_storage_usage(clock_at-interval '2 hours',999,1000,rows);
  assert sgi.platform_usage(provider,actor,org_a)->>'level'='critical';
  clock_at:=clock_at+interval '1 second';
  perform sgi.record_storage_usage(clock_at,0,null,jsonb_build_array(jsonb_build_object(
    'org_id',org_a,'category','reports','total_bytes',0,'file_count',0)));
  usage:=sgi.platform_usage(provider,actor,org_a);
  assert usage->>'total_bytes'='0' and usage->>'percent' is null and usage->>'level'='unavailable';
  assert sgi.platform_usage(provider,actor,org_b)->>'total_bytes' is null;
  perform sgi.record_storage_usage(clock_at+interval '1 second',0,1000,'[]');
  perform sgi.record_storage_usage(clock_at+interval '2 seconds',950,1000,'[]');
  assert (select count(*) from sgi.platform_deliveries where subject=actor)=3;
  select id into critical_job from sgi.platform_deliveries where subject=actor and state='pending' and id<>warning_job limit 1;
  update sgi.platform_principals set enabled=false where subject=actor;
  assert not exists(select from public.sgi_claim_platform_delivery(critical_job));
  assert (select state='cancelled' from sgi.platform_deliveries where id=critical_job);
  did_fail:=false;
  begin perform sgi.platform_usage(provider,actor,org_a);
  exception when raise_exception then did_fail:=sqlerrm='ACTION_FORBIDDEN'; end;
  assert did_fail;
end;
$test$;
rollback;
