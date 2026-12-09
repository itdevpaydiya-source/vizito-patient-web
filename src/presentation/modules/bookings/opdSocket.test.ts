import {describe,expect,it,vi} from 'vitest';
vi.mock('socket.io-client',()=>({io:vi.fn()}));
import {cardsFor,createVersionGate,scopeMatches} from './opdSocket';

const ev={scope:'d1:7:2026-12-07',doctor_id:'d1',facility_id:7,date:'2026-12-07',version:3,at:''};
describe('opd socket helpers',()=>{
 it('dedupes versions per scope',()=>{const g=createVersionGate();expect(g(ev)).toBe(true);expect(g(ev)).toBe(false);expect(g({...ev,version:2})).toBe(false);expect(g({...ev,version:4})).toBe(true);expect(g({...ev,scope:'d2:0:2026-12-07',version:1})).toBe(true);});
 it('matches doctor, facility and date',()=>{
  expect(scopeMatches(ev,{doctorId:'d1',facilityId:7,date:'2026-12-07T00:00:00Z'})).toBe(true);
  expect(scopeMatches(ev,{doctorId:'d2',facilityId:7,date:'2026-12-07'})).toBe(false);
  expect(scopeMatches(ev,{doctorId:'d1',facilityId:8,date:'2026-12-07'})).toBe(false);
  expect(scopeMatches(ev,{doctorId:'d1',facilityId:7,date:'2026-12-08'})).toBe(false);
  expect(scopeMatches({...ev,facility_id:null},{doctorId:'d1',facilityId:0,date:'2026-12-07'})).toBe(true);
  expect(scopeMatches(ev,{doctorId:null,date:'2026-12-07'})).toBe(true);
 });
 it('refetches only matching cards, or all when none match',()=>{
  const a={scope:()=>({doctorId:'d1',facilityId:7,date:'2026-12-07'})},b={scope:()=>({doctorId:'d9',date:'2026-12-07'})};
  expect(cardsFor(ev,[a,b])).toEqual([a]);expect(cardsFor({...ev,doctor_id:'x'},[a,b])).toEqual([a,b]);
 });
});
