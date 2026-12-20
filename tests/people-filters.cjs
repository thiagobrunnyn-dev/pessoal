/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the real pure helpers through the backend transpile harness. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),cache=new Map();
function load(relative){
 const file=path.resolve(root,relative);if(cache.has(file))return cache.get(file);
 const out={};cache.set(file,out);
 const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',compiled)(out,id=>id.startsWith('.')?load(path.resolve(path.dirname(file),id+'.ts')):require(id));
 return out;
}
const {peopleCategories,peopleNoSector,personCategoryKey,personSectorKey,groupPeopleBySector,peopleSectorOptions,
 filterPeople,emptyPeopleFilters,personSupervisorKey,missingPersonData}=load('lib/people-filters.ts');
const results=[];
function test(name,run){try{run();results.push(true);console.log('PASS',name);}catch(error){results.push(false);console.error('FAIL',name,error.stack);}}
const person=(id,extra={})=>({id,display_name:'João de teste',job_title:'Auxiliar',status:'active',directory:'collaborator',
 control_number:12,state_code:'PA',city:'Belém',client_id:'client-qa',cost_center_id:'center-qa',
 client:{id:'client-qa',name:'Empresa Exemplo'},cost_center:{id:'center-qa',client_id:'client-qa',name:'Obra Modelo'},...extra});
const ids=rows=>rows.map(p=>p.id);

test('the direct supervisor picker excludes caretakers and preserves regional limits',()=>{
 const {selectableDirectSupervisors}=load('lib/direct-supervisor-options.ts');
 const rows=[person('a',{job_title:'ENCARREGADO'}),person('b',{job_title:'supervisora de operações'}),
  person('c',{job_title:'ZELADORA',directory:'supervisor'}),person('d',{job_title:'SUPERVISOR',status:'archived'}),
  person('e',{job_title:'SUPERVISOR',directory:'guest'}),person('f',{job_title:'',directory:'supervisor'}),
  person('g',{job_title:'AUXILIAR DO ENCARREGADO'}),person('h',{job_title:'Supervisora',app_member_user_id:'own'})];
 const list=rows.map(p=>({ref:'person:'+p.id,profile_id:p.id,title:p.job_title,allowed_state_code:p.id==='b'?'PA':null}));
 list.push({ref:'account:owner',title:'Sócio-administrador'},{ref:'account:lead',title:'Encarregada de manutenção',allowed_state_code:'PA'},{ref:'account:own',title:'Supervisor'});
 const refs=a=>a.map(o=>o.ref);
 assert.deepEqual(refs(selectableDirectSupervisors(list,rows,'MG',rows[7])),['person:a','person:f']);
 assert.deepEqual(refs(selectableDirectSupervisors(list,rows,'PA',rows[7])),['person:a','person:b','person:f','account:lead']);
 const form=fs.readFileSync(path.join(root,'app/pessoas/people-directory.tsx'),'utf8');
 assert.match(form,/const supervisors=selectableDirectSupervisors/);
 assert.match(form,/<option value=\{supervisor\} disabled>Vínculo atual preservado<\/option>/);
 assert.match(form,/form\.set\('supervisor_ref', supervisor\)/);
});

test('categories classify registered title prefixes, including accents and both genders',()=>{
 for(const title of ['Encarregado de manutenção',' encarregada de equipe ','SUBENCARREGADO','Subencarregada de limpeza','SUB-ENCARREGADO','sub encarregada']){
  assert.equal(personCategoryKey(person(title,{job_title:title})), 'foreperson',title);
 }
 for(const title of ['Supervisor de operação','supervisora operacional'])assert.equal(personCategoryKey(person(title,{job_title:title})),'supervisor',title);
 for(const title of ['TÉCNICO DE REFRIGERAÇÃO','técnica de segurança'])assert.equal(personCategoryKey(person(title,{job_title:title})),'technician',title);
 assert.equal(personCategoryKey(person('prefix',{directory:'supervisor',job_title:'Encarregada de equipe'})),'foreperson');
 assert.equal(personCategoryKey(person('worker',{directory:'technician',job_title:'Supervisor de equipe'})),'supervisor');
});

test('fallbacks preserve directories without treating title fragments or guests as managers',()=>{
 for(const directory of ['collaborator','technician','supervisor','guest'])assert.equal(personCategoryKey(person(directory,{directory,job_title:''})),directory);
 for(const title of ['Auxiliar do encarregado','Apoio à supervisora','Tecnologia da informação','Supervisório']){
  assert.equal(personCategoryKey(person(title,{job_title:title})),'collaborator',title);
 }
 assert.equal(personCategoryKey(person('guest',{directory:'guest',job_title:'Encarregado de equipe'})),'guest');
 assert.equal(personCategoryKey(person('legacy',{directory:'unrecognized',job_title:''})),'collaborator');
 assert.deepEqual(peopleCategories.map(c=>c.id),['foreperson','collaborator','technician','supervisor','guest']);
 assert.ok(peopleCategories.every(c=>typeof c.name==='string'&&c.name));
});

test('sector groups normalize labels, sort sectors and keep Sem setor last without reordering people',()=>{
 const rows=[person('missing',{sector:null}),person('maintenance-first',{sector:' manutenção  predial '}),
  person('electrical',{sector:'Elétrica'}),person('maintenance-second',{sector:'MANUTENCAO PREDIAL'}),
  person('admin',{sector:'Administrativo'}),person('empty',{sector:' \t '})];
 const before=JSON.stringify(rows),groups=groupPeopleBySector(rows);
 assert.deepEqual(groups.map(g=>g.id),['ADMINISTRATIVO','ELETRICA','MANUTENCAO PREDIAL',peopleNoSector]);
 assert.deepEqual(groups.map(g=>g.name),['ADMINISTRATIVO','ELÉTRICA','MANUTENÇÃO PREDIAL','Sem setor']);
 assert.deepEqual(ids(groups[2].rows),['maintenance-first','maintenance-second']);
 assert.deepEqual(ids(groups[3].rows),['missing','empty']);
 assert.equal(groups[2].rows[0],rows[1]);assert.equal(JSON.stringify(rows),before);
 assert.deepEqual(peopleSectorOptions(rows),groups.map(({id,name})=>({id,name})));
 assert.equal(personSectorKey(person('old')),peopleNoSector);assert.deepEqual(groupPeopleBySector([]),[]);
});

test('category and sector are independent and combine with every existing filter',()=>{
 const supervisors=[{ref:'person:lead',display_name:'Responsável Exemplo',aliases:['account:lead-qa']}];
 const row=person('matching',{job_title:'Encarregada de limpeza',sector:'Limpeza',supervisor_account_user_id:'lead-qa'});
 const rows=[row,person('other-category',{sector:'Limpeza'}),person('other-sector',{job_title:'Encarregado de equipe',sector:'Administrativo'})];
 const filters={...emptyPeopleFilters,state:'PA',city:JSON.stringify(['PA','BELÉM']),supervisor:'person:lead',client:'client-qa',center:'center-qa',category:'foreperson',sector:'LIMPEZA'};
 assert.deepEqual(ids(filterPeople(rows,{...emptyPeopleFilters,category:'foreperson'},'',supervisors)),['matching','other-sector']);
 assert.deepEqual(ids(filterPeople(rows,{...emptyPeopleFilters,sector:'LIMPEZA'},'',supervisors)),['matching','other-category']);
 assert.deepEqual(ids(filterPeople(rows,filters,'limpeza encarregada',supervisors)),['matching']);
 for(const key of Object.keys(filters))assert.deepEqual(filterPeople(rows,{...filters,[key]:'not-matching'},'',supervisors),[],key);
 const {category,sector,...legacy}=emptyPeopleFilters;
 assert.equal(category,'');assert.equal(sector,'');assert.deepEqual(ids(filterPeople(rows,legacy,'',supervisors)),ids(rows));
});

test('search uses tokens across all visible fields, normalized/raw numbers, category and sector',()=>{
 const row=person('matching',{job_title:'Encarregada de limpeza',sector:'Operação',supervisor_profile_id:'lead',cost_center:{id:'center-qa',client_id:'client-qa',name:'Obra Modelo A1B2-CC07'}});
 const supervisors=[{ref:'person:lead',display_name:'Responsável Exemplo'}];
 for(const query of ['  JOAO   operacao 0012 ','12 joao','encarregados PA','responsavel obra empresa','operacao limpeza BELEM','João, (operação) #0012','A1B2-CC07 João','A1B2 CC07']){
  assert.deepEqual(ids(filterPeople([row],emptyPeopleFilters,query,supervisors)),['matching'],query);
 }
 assert.deepEqual(filterPeople([row],emptyPeopleFilters,'joao inexistente',supervisors),[]);
 assert.deepEqual(ids(filterPeople([row],emptyPeopleFilters,'\t \n',supervisors)),['matching']);
 assert.deepEqual(filterPeople([row],emptyPeopleFilters,'9999',supervisors),[]);
});

test('guest search keeps the existing exact phrase behavior and visible fields',()=>{
 const guest=person('guest',{directory:'guest',display_name:'João de teste',sector:'Setor Exclusivo',job_title:'Visitante'});
 assert.deepEqual(ids(filterPeople([guest],emptyPeopleFilters,'JOAO DE TESTE',[])),['guest']);
 assert.deepEqual(filterPeople([guest],emptyPeopleFilters,'teste joao',[]),[]);
 assert.deepEqual(filterPeople([guest],emptyPeopleFilters,'João, teste',[]),[]);
 assert.deepEqual(filterPeople([guest],emptyPeopleFilters,'setor exclusivo',[]),[]);
 assert.deepEqual(filterPeople([guest],emptyPeopleFilters,'hospedes',[]),[]);
});

test('filtering preserves supervisor aliases, unavailable sentinels and missing-data behavior',()=>{
 const supervisors=[{ref:'person:lead',display_name:'Responsável Exemplo',aliases:['account:lead-qa']}];
 const linked=person('linked',{supervisor_account_user_id:'lead-qa'}),unavailable=person('unavailable',{supervisor_profile_id:'outside',assignment_unavailable:true});
 assert.equal(personSupervisorKey(linked,supervisors),'person:lead');assert.equal(personSupervisorKey(unavailable,supervisors),'__unavailable__');
 assert.deepEqual(ids(filterPeople([linked,unavailable],{...emptyPeopleFilters,supervisor:'person:lead'},'',supervisors)),['linked']);
 assert.deepEqual(ids(filterPeople([linked,unavailable],{...emptyPeopleFilters,supervisor:'__unavailable__',client:'__unavailable__',center:'__unavailable__'},'',supervisors)),['unavailable']);
 assert.deepEqual(ids(filterPeople([linked,unavailable],{...emptyPeopleFilters,sector:peopleNoSector},'',supervisors)),['linked','unavailable']);
 assert.deepEqual(missingPersonData(person('missing',{job_title:'',state_code:null,city:'',client_id:null,cost_center_id:null})),['função','UF','cidade','empresa','centro de custo']);
 assert.deepEqual(missingPersonData(person('guest',{directory:'guest',job_title:'',state_code:null,city:''})),[]);
});

test('helpers preserve the authorized input set, row identities, status and ordering',()=>{
 const rows=[person('z',{display_name:'Zélia',sector:'Zeladoria'}),person('a',{display_name:'Ana',sector:'Apoio'}),person('b',{status:'archived'})];
 const before=JSON.stringify(rows),visible=filterPeople(rows,emptyPeopleFilters,'',[]);
 assert.deepEqual(ids(visible),ids(rows));assert.ok(visible.every((p,i)=>p===rows[i]));
 const grouped=groupPeopleBySector(visible);assert.equal(grouped.reduce((n,g)=>n+g.rows.length,0),rows.length);
 assert.equal(JSON.stringify(rows),before);assert.deepEqual(filterPeople([],emptyPeopleFilters,'',[]),[]);
});

console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));
if(results.some(passed=>!passed))process.exitCode=1;
