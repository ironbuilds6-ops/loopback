import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL || 'https://fjkmahewfcfgozooqosb.supabase.co'
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_WGv5bQ_rl0HPYpYlMNSMEw_rIKcXx1U'

export const supabase = createClient(url, key)

// Pull a readable message out of a failed Edge Function call.
export async function fnErrorMessage(error) {
  try {
    const body = await error?.context?.json?.()
    if (body?.error) return body.error
  } catch (_) { /* ignore */ }
  return error?.message || 'Something went wrong'
}
