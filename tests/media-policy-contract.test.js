import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const migration=readFileSync(new URL('../supabase/migrations/20261207_base_media_delete_integrity.sql',import.meta.url),'utf8')
const schema=readFileSync(new URL('../supabase/schema.sql',import.meta.url),'utf8')
const store=readFileSync(new URL('../src/store.js',import.meta.url),'utf8')
const fixture=readFileSync(new URL('./media-release-integrity.sql',import.meta.url),'utf8')

test('media SELECT requires a live material or historical release reference',()=>{
 assert.match(migration,/create or replace function private\.base_media_referenced\(/i)
 assert.match(migration,/public\.materials m[\s\S]*?m\.storage_path=target_name/i)
 assert.match(migration,/public\.releases r[\s\S]*?r\.snapshot->'materials'[\s\S]*?storage_path/i)
 assert.match(migration,/private\.can_read_space\(v_space_id,actor\)/)
 assert.match(migration,/and private\.base_media_read_permitted\(name\)/)
 assert.match(migration,/for select to anon,authenticated/)
 assert.match(migration,/create policy base_media_orphan_cleanup_select/)
 assert.match(migration,/storage\.allow_any_operation\(array\['object\.delete','object\.delete_many'\]\)/)
 assert.match(migration,/and private\.base_media_delete_permitted\(name\)/)
 assert.match(fixture,/Unreferenced upload was readable/)
 assert.match(fixture,/Orphan file may be listed using the cleanup policy/)
 assert.match(fixture,/Orphan cleanup may sign a download URL/)
 assert.match(fixture,/Published released media is not publicly readable/)
})

test('media DELETE denies working and released media but allows orphan cleanup',()=>{
 assert.match(migration,/private\.can_edit_space\(v_space_id,actor\)/)
 assert.match(migration,/not private\.base_media_referenced\(v_space_id,target_name\)/)
 assert.match(migration,/and private\.base_media_delete_permitted\(name\)/)
 assert.match(migration,/for delete to authenticated/)
 assert.match(fixture,/Released media was deletable after removal from live Space/)
 assert.match(fixture,/Unreferenced failed upload could not be cleaned/)
})

test('internal reference reader is not directly granted to the browser roles',()=>{
 assert.match(migration,/revoke all on function private\.base_media_referenced\(uuid,text\)[\s\S]*?from public,anon,authenticated,service_role;/)
 assert.match(migration,/grant execute on function private\.base_media_read_permitted\(text\)[\s\S]*?to anon,authenticated;/)
 assert.match(migration,/grant execute on function private\.base_media_delete_permitted\(text\)[\s\S]*?to authenticated;/)
 assert.doesNotMatch(migration,/grant execute on function private\.base_media_delete_permitted\(text\)[\s\S]*?to anon;/i)
 assert.match(schema,/create or replace function private\.base_media_referenced/)
 assert.match(schema,/and private\.base_media_read_permitted\(name\)/)
 assert.match(schema,/and private\.base_media_delete_permitted\(name\)/)
})

test('failed private restores remove material references before orphan Storage files',()=>{
 const restore=store.slice(store.indexOf('export async function importSpaceBackup('),store.indexOf('const UUID=',store.indexOf('export async function importSpaceBackup(')))
 assert.ok(restore.indexOf("await rest('materials',")>0)
 assert.ok(restore.indexOf("await rest('materials',") < restore.indexOf('for(const path of uploaded.reverse())'))
 assert.ok(restore.indexOf('for(const path of uploaded.reverse())') < restore.indexOf("await rest('spaces',"))
 assert.match(restore,/if\(remaining\.length\)cleaned=false/)
 assert.match(restore,/if\(!cleaned\)[\s\S]*?partial private Space may remain/)
})
