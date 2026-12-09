import {describe,expect,it} from 'vitest';
import {opdNotice,opdPath} from './opdNotice';
import type {PatientNotification} from '../../../services/notificationHelper';
const n=(title:string)=>({title,target_path:'/bookings/1'}) as PatientNotification;
describe('opdNotice',()=>{
 it('recognises OPD titles',()=>{
  expect(opdNotice(n("You're checked in — token A-12"))).toBe('token');
  expect(opdNotice(n('2 patients ahead of you'))).toBe('ahead');
  expect(opdNotice(n("Token A-12 — it's your turn"))).toBe('called');
  expect(opdNotice(n('You missed your call (A-12)'))).toBe('missed');
  expect(opdNotice(n('Dr. Rao is running about 20 min late'))).toBe('late');
  expect(opdNotice(n('Dr. Rao is on a short break'))).toBe('break');
  expect(opdNotice(n('Now seeing Dr. Rao — token B-3'))).toBe('moved');
  expect(opdNotice(n('You missed your appointment with Dr. Rao'))).toBe('noshow');
  expect(opdNotice(n('Lab report ready'))).toBeNull();
 });
 it('no-show links to rebook',()=>{expect(opdPath(n('You missed your appointment with Dr. Rao'))).toBe('/find-doctors');expect(opdPath(n('2 patients ahead of you'))).toBe('/bookings/1');});
});
