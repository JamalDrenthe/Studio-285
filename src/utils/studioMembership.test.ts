import { test } from 'node:test';
import assert from 'node:assert/strict';
import {initialMembership,inclusiveDate,studioExpiry,studioPlans,subscriptionStatus,validateMembership,type Membership} from '../firebase/studioMembership';

test('registration starts pending, approval alone never activates a plan',()=>{
  assert.equal(subscriptionStatus(initialMembership),'none');
  const approved={...initialMembership,decision:'approved'} as const;
  validateMembership(approved);
  assert.equal(subscriptionStatus(approved),'none');
});
test('subscription expiration honours the inclusive Amsterdam date in CET and CEST',()=>{
  for (const [day,end] of [['2027-01-15','2027-01-15T23:00:00.000Z'],['2027-03-28','2027-03-28T22:00:00.000Z'],['2027-10-31','2027-10-31T23:00:00.000Z']]) {
    const expiresAt=studioExpiry(day);
    assert.equal(new Date(expiresAt).toISOString(),end);
    assert.equal(inclusiveDate(expiresAt),day);
    const m:Membership={decision:'approved',plan:'studio',subscription:'active',expiresAt};
    assert.equal(subscriptionStatus(m,expiresAt-1),'active');
    assert.equal(subscriptionStatus(m,expiresAt),'expired');
    assert.throws(()=>validateMembership(m,expiresAt));
  }
  assert.throws(()=>studioExpiry('2027-02-29'));
});
test('membership state and plan quotas do not silently elevate unpaid accounts',()=>{
  const entry:Membership={...initialMembership,subscription:'active',plan:'pro',expiresAt:1e15};
  assert.throws(()=>validateMembership(entry));
  assert.throws(()=>validateMembership({...entry,decision:'approved',plan:null}));
  assert.deepEqual(Object.values(studioPlans).map(p=>[p.monthlyEuro,p.sampleBytes,p.libraryItems,p.presets,p.untagCredits]),[
    [30,1e9,0,false,10],[100,4e9,100,true,10],[200,8e9,1000,true,10],
  ]);
});
