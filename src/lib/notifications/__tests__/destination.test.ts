import {afterEach, expect, it, vi} from 'vitest';
import {sweepNotifications} from '@/lib/notifications/dispatch';
import {baseTables,eventRow,fakeSupabase} from '@/lib/notifications/__tests__/fake-supabase';
afterEach(()=>{vi.unstubAllGlobals(); vi.unstubAllEnvs()});
it.each(['on','off',undefined] as const)('only retries the original refused destination with recovery %s', async mode=>{
  vi.stubEnv('DELIVERY_RECOVERY',mode);
  const transport=vi.fn(async()=>new Response('ok',{status:200}));
  vi.stubGlobal('fetch',transport);
  const t=baseTables();
  const id='signal-'+(mode??'unset');
  t.notification_events.push(eventRow(id));
  const first=t.notification_channels[0];
  const refused=String(first.destination)+'B';
  t.notification_channels.push({...first,id:'ch-2',destination:refused},{...first,id:'ch-3',destination:String(first.destination)+'C'});
  for(const [key,message] of [['ch-1','[unknown] response timed out'],['ch-2','[refused_retry] connection never opened']]){
    t.notification_deliveries.push({event_id:id,user_id:'u1',channel:'slack',status:'failed',error_message:message,idempotency_key:id+':slack:'+key,created_at:new Date().toISOString()});
  }
  if (mode === 'on') t.notification_deliveries.reverse();
  const db=fakeSupabase(t);
  await Promise.all([1,2].map(()=>sweepNotifications(db,new Date(),{retriesOnly:true})));
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledWith(refused,expect.anything());
  expect(t.notification_deliveries.filter(d=>d.status==='sent').map(d=>d.idempotency_key)).toEqual([id+':slack:ch-2:retry1']);
});
