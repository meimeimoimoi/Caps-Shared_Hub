import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
const module = { exports: {} }
const code = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-qualifications/constants.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
vm.runInThisContext(`(function(module,exports){${code}\n})`)(module,module.exports)
const { supplementBlocker, applicantQualificationHistory, isQualificationUnderReview } = module.exports
const data = { canSupplement:true, submittedAt:'2026-12-10T00:00:00Z', evidence:[], awaitsNewEvidence:false, newEvidenceRequiredFor:[] }
test('supplement accepts explanation or a new own file, but not old or reused evidence',()=>{
 assert.equal(supplementBlocker(data,'',false,false),'explanation')
 assert.equal(supplementBlocker(data,'Explanation',false,false),null)
 for(const [code,uploadedAt,expected] of [['COMPETENCY','2026-12-11T00:00:00Z',null],['CV','2026-12-11T00:00:00Z','explanation'],['COMPETENCY','2026-12-09T00:00:00Z','explanation']]) assert.equal(supplementBlocker({...data,evidence:[{code,uploadedAt}]},'',false,false),expected)
})
test('unsaved edits, pending writes and server permission block submission',()=>{
 assert.equal(supplementBlocker(data,'Explanation',true,false),'unsaved')
 assert.equal(supplementBlocker(data,'Explanation',false,true),'busy')
 assert.equal(supplementBlocker({...data,canSupplement:false},'Explanation',false,false),'permission')
})
test('reapplication requires new files for all server-requested competencies',()=>{
 const fresh={...data,awaitsNewEvidence:true,evidence:[{code:'COMPETENCY',uploadedAt:'2026-12-11T00:00:00Z'}]}
 assert.equal(supplementBlocker({...fresh,newEvidenceRequiredFor:['C3']},'Explanation',false,false),'newEvidence')
 assert.equal(supplementBlocker(fresh,'',false,false),null)
})
test('final approval shares review presentation and internal returns stay hidden',()=>{
 assert.equal(isQualificationUnderReview('PENDING_FINAL_APPROVAL'),true)
 assert.equal(isQualificationUnderReview('COMPETENCY_REVIEW'),true)
 assert.equal(isQualificationUnderReview('APPROVED_FOR_SERVICE'),false)
 const events=[{fromStatus:'PREPARING',toStatus:'COMPETENCY_REVIEW'},{fromStatus:'COMPETENCY_REVIEW',toStatus:'PENDING_FINAL_APPROVAL'},{fromStatus:'PENDING_FINAL_APPROVAL',toStatus:'COMPETENCY_REVIEW'},{fromStatus:'PENDING_FINAL_APPROVAL',toStatus:'APPROVED_FOR_SERVICE'}]
 assert.deepEqual(applicantQualificationHistory({history:events}),[events[0],events[3]])
})
