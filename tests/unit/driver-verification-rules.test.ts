import {describe,expect,it} from 'vitest';
import {calculateDriverVerificationRisk,evaluateDriverVerification,REQUIRED_DRIVER_CHECKS,REQUIRED_DRIVER_DOCUMENTS} from '../../supabase/functions/_shared/driver-verification-rules';
const docs=REQUIRED_DRIVER_DOCUMENTS.map(document_type=>({document_type,status:'verified'}));
const checks=REQUIRED_DRIVER_CHECKS.map(check_type=>({check_type,status:'passed' as const}));
describe('driver verification rules',()=>{
 it('blocks missing mandatory evidence',()=>{const r=evaluateDriverVerification({documents:docs.filter(d=>d.document_type!=='vehicle_inspection'),checks});expect(r.decision).not.toBe('approved');expect(r.missingDocuments).toContain('vehicle_inspection');});
 it('escalates unavailable external authorities',()=>{const r=evaluateDriverVerification({documents:docs,checks:checks.map(c=>c.check_type==='vehicle_registry'?{...c,status:'unavailable' as const}:c)});expect(r.decision).toBe('manual_review');expect(r.autoApprovable).toBe(false);});
 it('requires separate liveness and face-match checks',()=>{const r=evaluateDriverVerification({documents:docs,checks:checks.filter(c=>c.check_type!=='liveness')});expect(r.missingChecks).toContain('liveness');expect(r.autoApprovable).toBe(false);});
 it('requires an owner authorization document for an authorized vehicle',()=>{const r=evaluateDriverVerification({documents:docs,checks,ownershipType:'authorized'});expect(r.missingDocuments).toContain('owner_authorization');});
 it('caps risk at 100',()=>{const r=calculateDriverVerificationRisk([{code:'duplicate_doc',weight:60,present:true},{code:'expired_policy',weight:50,present:true}]);expect(r.score).toBe(100);});
 it('prefers a real passed check over a stale provider-unavailable record',()=>{
  const mixed=[...checks,{check_type:'vehicle_registry',status:'unavailable' as const,provider:'not_configured'}];
  const r=evaluateDriverVerification({documents:docs,checks:mixed});
  expect(r.autoApprovable).toBe(true);
 });
 it('lets a recorded compliance attestation override a provider failure',()=>{
  const mixed=[...checks,{check_type:'vehicle_registry',status:'failed' as const,provider:'dvld'},{check_type:'vehicle_registry',status:'passed' as const,provider:'manual_compliance_review'}];
  const r=evaluateDriverVerification({documents:docs,checks:mixed});
  expect(r.autoApprovable).toBe(true);
 });
 it('never approves documents that are uploaded but not verified',()=>{
  const pending=docs.map(d=>d.document_type==='identity_front'?{...d,status:'uploaded'}:d);
  const r=evaluateDriverVerification({documents:pending,checks});
  expect(r.autoApprovable).toBe(false);
  expect(r.unverifiedDocuments).toContain('identity_front');
  expect(r.decision).toBe('processing');
 });
 it('never approves while a mandatory document awaits manual review',()=>{
  const pending=docs.map(d=>d.document_type==='vehicle_registration'?{...d,status:'manual_review'}:d);
  const r=evaluateDriverVerification({documents:pending,checks});
  expect(r.autoApprovable).toBe(false);
  expect(r.decision).toBe('manual_review');
 });
 it('approves only when all documents and checks pass with low risk',()=>{const r=evaluateDriverVerification({documents:docs,checks,signals:[{code:'ok',weight:0,present:true}]});expect(r.autoApprovable).toBe(true);expect(r.decision).toBe('approved');});
});
