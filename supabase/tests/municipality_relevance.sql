-- Somente o catálogo público do IBGE é lido. A projeção ordenada alimenta os dois gateways autorizados.
begin;
do $$
declare
  base jsonb := '{"q":"Bom Jesus","after":{"version":2}}';
  batch jsonb;
  previous jsonb;
  all_items jsonb;
  collected jsonb := '[]';
  codes text[];
begin
  all_items := sgi.directory_list(null,'selectors.municipalities',base || '{"limit":101}');
  select array_agg(item->>'code' order by ord) into codes
    from jsonb_array_elements(all_items) with ordinality as rows(item,ord) where ord <= 5;
  assert codes = array['2201903','2401701','2502201','4202537','4302303'], 'Os cinco homônimos devem preceder todos os parciais';
  assert jsonb_array_length(all_items)>5 and all_items->5->>'match_class'='1';
  assert (select array_agg(distinct (item->>'match_class')::int order by (item->>'match_class')::int)
    from jsonb_array_elements(all_items) item) = array[0,1,2];
  assert not exists(select from (select (item->>'match_class')::int as rank,
    lag((item->>'match_class')::int) over (order by ord) as prev
    from jsonb_array_elements(all_items) with ordinality x(item,ord)) ordered where rank < prev);
  loop
    batch := sgi.directory_list(null,'selectors.municipalities',base || '{"limit":3}');
    exit when batch='[]';
    collected := collected || batch;
    assert jsonb_array_length(collected)<=jsonb_array_length(all_items), 'Página repetida';
    previous := batch->-1;
    base := jsonb_set(base,'{after}',jsonb_build_object('version',2,'match_class',previous->'match_class','code',previous->'code'));
  end loop;
  assert collected=all_items, 'Perda ou duplicação entre páginas';
  assert sgi.directory_list(null,'selectors.municipalities','{"q":"sao paulo","limit":1,"after":{"version":2}}')->0->>'code'='3550308';
  assert sgi.directory_list(null,'selectors.municipalities','{"q":"4302303","uf":"RS","after":{"version":2}}')->0->>'name'='Bom Jesus';
  batch := sgi.directory_list(null,'selectors.municipalities','{"uf":"PI","after":{"version":2}}');
  assert jsonb_array_length(batch)>0 and not exists(select from jsonb_array_elements(batch) r where r->>'uf'<>'PI');
  assert sgi.directory_list(null,'selectors.municipalities','{"q":"Bom Jesus","limit":1}')->0->>'code'='1501576', 'Web anterior preservada';
end $$;
rollback;
