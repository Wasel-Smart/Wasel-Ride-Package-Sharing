export const REQUIRED_DRIVER_DOCUMENTS = ['identity_front','selfie','driving_license_front','vehicle_registration','insurance_certificate','vehicle_inspection'] as const;
export const OPTIONAL_DRIVER_DOCUMENTS = ['identity_back','driving_license_back','owner_authorization'] as const;
export const REQUIRED_DRIVER_CHECKS = ['identity','liveness','face_match','document_ocr','document_authenticity','driving_license_registry','vehicle_registry','insurance_registry','vehicle_inspection_registry','ownership_or_authorization'] as const;
export type DriverVerificationCheckStatus = 'pending'|'passed'|'failed'|'manual_review'|'unavailable'|'retrying';
export interface VerificationSignal { code:string; weight:number; present:boolean }
export interface DriverVerificationRuleInput {
 documents:Array<{document_type:string;status:string}>;
 checks:Array<{check_type:string;status:DriverVerificationCheckStatus;provider?:string}>;
 signals?:VerificationSignal[];
 ownershipType?:'self'|'authorized';
}
export interface DriverVerificationDecision {
 riskScore:number; riskReasons:string[]; missingDocuments:string[]; missingChecks:string[]; unverifiedDocuments:string[];
 failedChecks:string[]; unavailableChecks:string[];
 decision:'processing'|'manual_review'|'rejected'|'approved'; autoApprovable:boolean;
}
export function calculateDriverVerificationRisk(signals:VerificationSignal[]=[]):{score:number;reasons:string[]} {
 const present=signals.filter(signal=>signal.present);
 const score=Math.min(100,present.reduce((sum,signal)=>sum+(Number.isFinite(signal.weight)?Math.max(0,signal.weight):0),0));
 return {score,reasons:present.map(signal=>signal.code).slice(0,20)};
}
export function evaluateDriverVerification(input:DriverVerificationRuleInput):DriverVerificationDecision {
 const documentTypes=new Set(input.documents.filter(d=>['uploaded','processing','manual_review','verified'].includes(d.status)).map(d=>d.document_type));
 const documentStatus=new Map(input.documents.map(document=>[document.document_type,document.status]));
 const missingDocuments:string[]=REQUIRED_DRIVER_DOCUMENTS.filter(type=>!documentStatus.has(type)||!['uploaded','processing','manual_review','verified'].includes(documentStatus.get(type)??''));
 if(input.ownershipType==='authorized'&&!documentStatus.has('owner_authorization')) missingDocuments.push('owner_authorization');
 const mandatoryTypes=[...REQUIRED_DRIVER_DOCUMENTS,...(input.ownershipType==='authorized'?['owner_authorization']:[])];
 const unverifiedDocuments=mandatoryTypes.filter(type=>documentStatus.get(type)!=='verified');
 const checkMap=new Map<string,DriverVerificationCheckStatus>();
 const manualOverrides=new Set<string>();
 const priority:Record<DriverVerificationCheckStatus,number>={pending:1,retrying:2,unavailable:3,manual_review:4,passed:5,failed:6};
 for(const check of input.checks){
  if(check.provider==='manual_compliance_review'){
   checkMap.set(check.check_type,check.status);
   manualOverrides.add(check.check_type);
   continue;
  }
  if(manualOverrides.has(check.check_type)) continue;
  const current=checkMap.get(check.check_type);
  if(current===undefined||priority[check.status]>priority[current]) checkMap.set(check.check_type,check.status);
 }
 const missingChecks=REQUIRED_DRIVER_CHECKS.filter(type=>!checkMap.has(type));
 const failedChecks=REQUIRED_DRIVER_CHECKS.filter(type=>checkMap.get(type)==='failed');
 const unavailableChecks=REQUIRED_DRIVER_CHECKS.filter(type=>['unavailable','manual_review'].includes(checkMap.get(type)??''));
 const risk=calculateDriverVerificationRisk(input.signals);
 const allChecksPassed=REQUIRED_DRIVER_CHECKS.every(type=>checkMap.get(type)==='passed');
 const allDocumentsPresent=missingDocuments.length===0;
 const allDocumentsVerified=unverifiedDocuments.length===0;
 const autoApprovable=allDocumentsPresent&&allDocumentsVerified&&allChecksPassed&&risk.score<20;
 let decision:DriverVerificationDecision['decision']='processing';
 if(failedChecks.length>0) decision='manual_review';
 else if(unavailableChecks.length>0||missingChecks.length>0) decision=allDocumentsPresent?'manual_review':'processing';
 else if(!allDocumentsVerified) decision=input.documents.some(document=>mandatoryTypes.includes(document.document_type)&&document.status==='manual_review')?'manual_review':'processing';
 else if(autoApprovable) decision='approved';
 else if(risk.score>=20) decision='manual_review';
 return {riskScore:risk.score,riskReasons:risk.reasons,missingDocuments,missingChecks,unverifiedDocuments,failedChecks,unavailableChecks,decision,autoApprovable};
}
