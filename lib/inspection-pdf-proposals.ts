import type {PdfTechnicalPreview} from './inspection-pdf-import-model';
import type {MobilizationEnvironment} from './mobilizations';
export type InventoryPdfProposal={sourceId:string;sourceCode:string;item:PdfTechnicalPreview['items'][number]};
export const pdfItemIdentity=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function appendPdfProposals<T extends {id:string;label:string;environment_id:string|null}>(environments:MobilizationEnvironment[],items:T[],proposals:InventoryPdfProposal[],create:(p:InventoryPdfProposal,environmentId:string|null)=>T){
 const nextEnvironments=environments.map(e=>({...e})),nextItems=items.map(i=>({...i}));let added=0,skipped=0;
 for(const p of proposals){if(nextItems.length>=100){skipped++;continue;}let environmentId:string|null=null;
 if(p.item.environment){let environment=nextEnvironments.find(e=>pdfItemIdentity(e.label)===pdfItemIdentity(p.item.environment));if(!environment){if(nextEnvironments.length>=100){skipped++;continue;}environment={id:crypto.randomUUID(),label:p.item.environment,kind:'other',level:null,layout:null,single_beds:null};nextEnvironments.push(environment);}environmentId=environment.id;}
 if(nextItems.some(i=>i.environment_id===environmentId&&pdfItemIdentity(i.label)===pdfItemIdentity(p.item.name))){skipped++;continue;}
 nextItems.push(create(p,environmentId));added++;
 }
 return {environments:nextEnvironments,items:nextItems,added,skipped};
}
