const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../product-core.js');
const start = Date.parse('2026-01-10T12:00:00+08:00');
const day = 86400000;
function send(state,type,data,at=start) { const r=core.dispatch(state,{type,actorId:'u',...data},at); assert.equal(r.error,undefined); return r.state; }
function initial() { let s=send(core.emptyState(),'createProfile',{id:'u',name:'用户'}); return send(s,'completeOnboarding',{opening:0,expected:null,paydayDay:null,fixedStatus:'unknown',creditStatus:'unknown',items:[]}); }
test('trial begins at onboarding completion and expires exactly after 168 hours',()=>{const s=initial(); assert.equal(core.view(s,'u',start).subscription.status,'trial'); assert.equal(core.view(s,'u',start+7*day-1).subscription.status,'trial'); assert.equal(core.view(s,'u',start+7*day).subscription.status,'trialEnded');});
test('backdated entry counts on recording day and deleting it reverses progress',()=>{let s=initial(); s=send(s,'recordEntry',{entry:{id:'entry1',type:'expense',amount:100,date:'2026-01-10'}},start+day); let v=core.view(s,'u',start+day).subscription; assert.deepEqual(v.days,['2026-01-11']); s=send(s,'removeEntry',{id:'entry1'},start+day); assert.equal(core.view(s,'u',start+day).subscription.days.length,0);});
test('seven recorded days earn trial discount and undo no-spend removes its day',()=>{let s=initial(); for(let i=0;i<7;i++) s=send(s,'markNoSpend',{},start+i*day); assert.equal(core.view(s,'u',start+6*day).subscription.nextPrice,1500); s=send(s,'undoNoSpend',{},start+6*day); assert.equal(core.view(s,'u',start+6*day).subscription.nextPrice,1800);});
