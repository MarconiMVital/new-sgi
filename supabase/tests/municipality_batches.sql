-- Lotes nacionais: a suíte altera exclusivamente a transação descartada ao fim.
begin;
do $$
declare
  baseline sgi.municipality_batches;
  rows jsonb;
  changed jsonb;
  checksum text;
  retired text;
  active_count int;
begin
  select * into strict baseline from sgi.municipality_batches order by version desc limit 1;
  select jsonb_agg(jsonb_build_object('code',code,'name',name,'uf',uf) order by code)
    into rows from sgi.municipality_batch_rows where version=baseline.version;
  select count(*) into active_count from sgi.municipalities where is_active;
  if baseline.official_count<>active_count or active_count<>jsonb_array_length(rows) then raise exception 'contagem do lote'; end if;
  if has_function_privilege('sgi_auth_broker','sgi.publish_municipality_batch(text,text,text,integer,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','sgi.municipalities','UPDATE') then raise exception 'carga exposta'; end if;
  perform sgi.publish_municipality_batch(baseline.version,baseline.source_digest,baseline.records_digest,active_count,rows);
  begin
    perform sgi.publish_municipality_batch(baseline.version,repeat('1',64),baseline.records_digest,active_count,rows);
    raise exception 'aceitou redefinir versão';
  exception when raise_exception then if sqlerrm<>'BATCH_VERSION_CONFLICT' then raise; end if; end;
  begin
    perform sgi.publish_municipality_batch('IBGE-9999-01-01',repeat('1',64),baseline.records_digest,active_count,rows-0);
    raise exception 'aceitou lote truncado';
  exception when raise_exception then if sqlerrm<>'INVALID_BATCH_COUNT' then raise; end if; end;
  begin
    perform sgi.publish_municipality_batch('IBGE-9999-01-01',repeat('1',64),baseline.records_digest,active_count,
      jsonb_set(rows,'{0,uf}','"ZZ"'));
    raise exception 'aceitou UF inválida';
  exception when raise_exception then if sqlerrm<>'INVALID_BATCH_ROW' then raise; end if; end;
  -- Excluir um código no lote substituto não destrói sua referência histórica.
  retired:=rows->0->>'code';
  changed:=rows-0;
  select encode(sha256(convert_to(string_agg(code||chr(9)||name||chr(9)||uf,chr(10) order by code collate "C"),'UTF8')),'hex')
    into checksum from jsonb_to_recordset(changed) as r(code text,name text,uf text);
  perform sgi.publish_municipality_batch('IBGE-9999-01-01',repeat('1',64),checksum,active_count-1,changed);
  if not exists(select from sgi.municipalities where ibge_code=retired and not is_active)
    or not exists(select from sgi.municipality_batch_rows where version=baseline.version and code=retired)
    then raise exception 'referência histórica perdida'; end if;
  perform sgi.publish_municipality_batch(baseline.version,baseline.source_digest,baseline.records_digest,active_count,rows);
  if exists(select from sgi.municipalities where ibge_code=retired and is_active)
    then raise exception 'replay antigo alterou a publicação corrente'; end if;
end $$;
rollback;
