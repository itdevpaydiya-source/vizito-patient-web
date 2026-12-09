import type {PatientNotification} from '../../../services/notificationHelper';

/** OPD queue notifications (vizito-booking OpdNotifyService). The feed carries no OPD type, so they are recognised by their fixed titles. */
export type OpdNotice='token'|'ahead'|'called'|'missed'|'late'|'break'|'started'|'moved'|'noshow';
const rules:[OpdNotice,RegExp][]=[
 ['noshow',/^You missed your appointment with /i],['missed',/^You missed your call/i],['called',/it's your turn$/i],
 ['token',/^You're checked in — token /i],['ahead',/^\d+ patients? ahead of you$/i],['late',/ is running about \d+ min late$/i],
 ['break',/ is on a short break$/i],['started',/ has started OPD$/i],['moved',/^Now seeing .+ — token /i]];
export function opdNotice(n:Pick<PatientNotification,'title'>):OpdNotice|null{const t=String(n.title||'').trim();return rules.find(([,r])=>r.test(t))?.[0]??null;}
/** No-show rows open Find Doctors to rebook (the notification has no doctor id, so the doctor can't be preselected). */
export const opdPath=(n:PatientNotification)=>opdNotice(n)==='noshow'?'/find-doctors':n.target_path;
export const opdAction:Record<OpdNotice,string>={token:'View queue',ahead:'View queue',called:'View queue',missed:'View details',late:'View queue',break:'View queue',started:'View queue',moved:'View queue',noshow:'Book again'};
