import { describe,it,expect } from 'vitest';
import { buildLeadSpplyExport, buildLeadSpplyPartners } from '../../supabase/functions/_shared/leadspplyExport';
describe('LeadSpply export',()=>{
 const user={id:'u1',email:'jane@thepncl.com',app_metadata:{onboarding_id:'o1'}};
 const onboarding=[{id:'o1',supabase_user_id:'u1',first_name:'Jane',last_name:'Doe',personal_email:'jane@gmail.com',workspace_email:user.email,referrer_user_id:'parent',npn:'1234',status:'ready',created_at:'2026-10-01',ssn_encrypted:'secret',temporary_password_encrypted:'secret'}];
 it('exports identity, parent and tier with effective date',()=>{
  const [r]=buildLeadSpplyExport([user],[{user_id:'u1',comp_level:90,agent_number:12}],onboarding,[{user_id:'u1',comp_level:90,effective_at:'2026-10-01'}]);
  expect(r).toMatchObject({first_name:'Jane',parent_id:'parent',comp_level:90,npn:'1234',comp_effective_at:'2026-10-01'});
  expect(r).not.toHaveProperty('ssn_encrypted');expect(r).not.toHaveProperty('temporary_password_encrypted');expect(r).not.toHaveProperty('app_metadata');
 });
 it('resolves metadata ahead of later duplicate records',()=>expect(buildLeadSpplyExport([user],[],[...onboarding,{...onboarding[0],id:'o2',created_at:'2026-10-02',referrer_user_id:'wrong'}],[])[0].parent_id).toBe('parent'));
 it('requires a completed, ready enrollment bound to the current user and work email',()=>{
  const complete={...onboarding[0],enrollment_status:'ready',onboarding_completed_at:'2026-10-02'};
  const exported=(row={},metadata={})=>buildLeadSpplyExport(
    [{...user,app_metadata:{...user.app_metadata,enrollment_version:3,enrollment_ready:true,...metadata}}],
    [],[{...complete,...row}],[],Date.parse('2026-12-01'))[0];
  expect(exported().onboarding_completed).toBe(true);
  expect(exported({status:'credentials_viewed'}).onboarding_completed).toBe(true);
  expect(exported()).not.toHaveProperty('onboarding_completed_at');
  for (const row of [{status:'manual'},{status:'failed'},{released_at:'2026-11-01'},
    {supabase_user_id:null},{workspace_email:'other@thepncl.com'},{enrollment_status:'awaiting_google_sign_in'},
    {onboarding_completed_at:null},{onboarding_completed_at:'2027-01-01'},{first_name:null}]) {
    expect(exported(row).onboarding_completed).toBe(false);
  }
  expect(exported({},{onboarding_id:'other'}).onboarding_completed).toBe(false);
  expect(exported({},{enrollment_ready:false}).onboarding_completed).toBe(false);
 });
 it('falls back to workspace email for legacy records',()=>expect(buildLeadSpplyExport([{id:'legacy',email:user.email}],[],onboarding,[])[0].parent_id).toBe('parent'));
 it('ignores released and failed enrollments',()=>expect(buildLeadSpplyExport([user],[],[{...onboarding[0],released_at:'2026-10-02'},{...onboarding[0],id:'bad',status:'failed'}],[])[0].parent_id).toBeNull());
 it('includes PNCL users without portal profile instead of omitting an upline',()=>expect(buildLeadSpplyExport([user],[],onboarding,[])[0]).toMatchObject({id:'u1',comp_level:null,agent_number:null}));
 it('does not invent the date of an unknown or cleared tier',()=>{
  expect(buildLeadSpplyExport([user],[{user_id:'u1',comp_level:95}],[],[{user_id:'u1',comp_level:90,effective_at:'2026-10-01'}])[0].comp_effective_at).toBeNull();
  expect(buildLeadSpplyExport([user],[{user_id:'u1',comp_level:null}],[],[{user_id:'u1',comp_level:90,effective_at:'2026-10-01'}])[0].comp_effective_at).toBeNull();
 });
 it('exports verified and active eligibility only from Auth lifecycle fields',()=>{
  const now=Date.parse('2026-10-15T12:00:00Z');
  const exportUser=(auth: Record<string, unknown>)=>buildLeadSpplyExport([{...user,...auth}],[],[],[],now)[0];
  expect(exportUser({email_confirmed_at:'2026-10-01T00:00:00Z'})).toMatchObject({email_verified:true,account_active:true});
  expect(exportUser({email_confirmed_at:null})).toMatchObject({email_verified:false,account_active:true});
  expect(exportUser({email_confirmed_at:'not-a-date'})).toMatchObject({email_verified:false,account_active:true});
  expect(exportUser({email_confirmed_at:'2026-10-16T00:00:00Z'})).toMatchObject({email_verified:false,account_active:true});
  expect(exportUser({email_confirmed_at:'2026-10-01T00:00:00Z',banned_until:'2026-10-16T00:00:00Z'})).toMatchObject({email_verified:true,account_active:false});
  expect(exportUser({email_confirmed_at:'2026-10-01T00:00:00Z',banned_until:'not-a-date'})).toMatchObject({email_verified:true,account_active:false});
  expect(exportUser({email_confirmed_at:'2026-10-01T00:00:00Z',banned_until:'2026-10-14T00:00:00Z'})).toMatchObject({email_verified:true,account_active:true});
  expect(exportUser({email_confirmed_at:'2026-10-01T00:00:00Z',deleted_at:'2026-10-14T00:00:00Z'})).toMatchObject({email_verified:true,account_active:false});
  expect(exportUser({email_confirmed_at:'2026-10-01T00:00:00Z',is_anonymous:true})).toMatchObject({email_verified:true,account_active:false});
  expect(exportUser({user_metadata:{email_confirmed_at:'2026-10-01T00:00:00Z',is_anonymous:false}})).toMatchObject({email_verified:false,account_active:true});
 });
});
describe('shared hierarchy export',()=>{
 it('exports only canonical partner UUID pairs and no admin metadata',()=>{
  expect(buildLeadSpplyPartners([{id:'a'},{id:'b'}],[{id:'private-row',user_id_a:'b',user_id_b:'a',created_by_admin_id:'private-admin'}]))
    .toEqual([{user_id_a:'a',user_id_b:'b'}]);
 });
 it('omits pairs outside the exported identity allowlist',()=>{
  expect(buildLeadSpplyPartners([{id:'a'}],[{user_id_a:'a',user_id_b:'private-user'}])).toEqual([]);
 });
});
