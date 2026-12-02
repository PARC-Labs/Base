import {createPublicSpaceHandler} from './handler.js'

Deno.serve(createPublicSpaceHandler({
 baseUrl:Deno.env.get('SUPABASE_URL'),
 publicKey:Deno.env.get('SUPABASE_ANON_KEY')
}))
