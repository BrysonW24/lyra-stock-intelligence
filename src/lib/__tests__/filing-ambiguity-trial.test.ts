import { it, expect } from 'vitest'
import { annual } from '@/lib/sec/parse'
it('never reverts to an older row on a disputed later filing in any order', () => {
  const a = { start:'2025-01-01',end:'2025-12-31',filed:'2026-02-02',form:'10-K',fp:'FY',accn:'01',val:120 }
  const b = {...a, val:150}
  const old = {...a, accn:'00',filed:'2026-02-01',val:99}
  const read = (rows:typeof a[]) => annual({facts:{'us-gaap':{Revenues:{units:{USD:rows}}}}}, 'Revenues')
  expect(read([a,old,a])[0]?.val).toBe(120)
  for (const rows of [[a,b,old],[b,a,old],[old,a,b],[old,b,a],[b,old,a],[a,old,b]]) expect(read(rows)).toEqual([])
})
