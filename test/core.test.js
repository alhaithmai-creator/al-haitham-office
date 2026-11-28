import test from 'node:test';
import assert from 'node:assert/strict';
import {EMPLOYEES,PHASES,hashPassword,verifyPassword} from '../src/core.js';

test('the company has ten named specialist employees',()=>{assert.equal(EMPLOYEES.length,10);assert.deepEqual(EMPLOYEES.map(x=>x.id),['layla','noor','karim','mona','yousef','sara','omar','reem','adam','khaled']);});
test('the roadmap contains six sequential phases',()=>{assert.equal(PHASES.length,6);assert.deepEqual(PHASES.map(x=>x.n),[1,2,3,4,5,6]);});
test('password hashes are salted and verifiable',()=>{const salt='test-salt';const hash=hashPassword('correct horse battery staple',salt);assert.equal(verifyPassword('correct horse battery staple',{salt,passwordHash:hash}),true);assert.equal(verifyPassword('wrong',{salt,passwordHash:hash}),false);assert.notEqual(hash,hashPassword('correct horse battery staple','different-salt'));});

test('phase five includes internal document and reporting tools',()=>{const phase=PHASES.find(x=>x.n===5);assert.ok(phase.items.some(x=>x.includes('مكتبة مستندات')));assert.ok(phase.items.some(x=>x.includes('تقارير تنفيذية')));});
test('phase six explicitly distinguishes completed checks from pending production validation',()=>{const phase=PHASES.find(x=>x.n===6);assert.match(phase.status,/متبقٍ/);assert.ok(phase.items.some(x=>x.includes('اختبار ضغط')));});

test('knowledge retrieval ranks relevant exact terms and excludes unrelated entries',async()=>{const {rankKnowledgeEntries}=await import('../src/agents.js');const items=[{kind:'document',title:'سياسة المصروفات',content:'اعتماد المصروفات المالية يتطلب موافقة المالك',at:'2026-01-01'},{kind:'memory',title:'محتوى تسويقي',content:'خطة نشر مقاطع الفيديو',at:'2026-01-02'}];const result=rankKnowledgeEntries(items,'المصروفات المالية',5);assert.equal(result.length,1);assert.equal(result[0].title,'سياسة المصروفات');});
