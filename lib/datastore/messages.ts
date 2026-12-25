// lib/datastore/messages.ts — Domaine messages (extrait de lib/datastore.ts, zero changement).
// Point d'entree public : lib/datastore.ts (hub, re-export).

import { supabase } from '../supabase';
import type { Message } from '../store';
import { DatastoreResult, marshalMessage, unmarshalMessage } from './_shared';

// ─────────────────────────────────────────────────────────────
// MESSAGES
// ─────────────────────────────────────────────────────────────



export async function fetchMessages(userId: string): Promise<DatastoreResult<Message[]>> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .or(`from_id.eq.${userId},to_id.eq.${userId}`)
    .limit(200)
  // Charger aussi les messages où l'utilisateur est en CC
  const { data: ccData, error: ccError } = await supabase
    .from('messages')
    .select('*')
    .filter('cc_id', 'cs', `["${userId}"]`)
    .limit(200)
  const merged = [...(data ?? []), ...(ccData ?? [])]
  const seen = new Set<string>()
  const unique = merged.filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true })
  unique.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  return { data: unique.map(unmarshalMessage) as Message[], error: error?.message ?? ccError?.message ?? null }
}

export async function createMessage(payload: Omit<Message, 'id' | 'created_at'>): Promise<DatastoreResult<Message>> {
  try {
    const now = new Date().toISOString()
    const marshalled = marshalMessage(payload as Partial<Message>)
    // Utiliser l'ID fourni par le payload (même que l'optimistic update)
    if (!marshalled.id) marshalled.id = crypto.randomUUID()
    if (!marshalled.created_at) marshalled.created_at = now
    // messages.conversation_id est une clé étrangère vers conversations(id) :
    // pour un fil (contextuel ou non), créer/mettre à jour la conversation
    // avant l'insertion du message, sinon viol de FK.
    if (typeof marshalled.conversation_id === 'string' && marshalled.conversation_id) {
      const convId = marshalled.conversation_id
      const toIds = typeof payload.to_id === 'string' ? [payload.to_id] : (payload.to_id || [])
      const participants = Array.from(new Set(
        [payload.from_id, ...toIds, ...(payload.cc_id || [])].filter((id): id is string => typeof id === 'string' && !!id),
      ))
      const { error: convError } = await supabase
        .from('conversations')
        .upsert({
          id: convId,
          participants,
          dernier_message: (payload.body || '').replace(/\s+/g, ' ').slice(0, 240),
          canal: payload.canal || 'interne',
          aerodrome_id: payload.aerodrome_id || null,
          updated_at: now,
        }, { onConflict: 'id' })
      if (convError) {
        console.warn('[datastore/createMessage] Conversation upsert:', convError.message)
      }
    }
    const { data, error } = await supabase
      .from('messages')
      .insert(marshalled)
      .select()
      .single()
    if (error) {
      console.error('[datastore/createMessage] Supabase error:', error)
      return { data: null, error: error?.message ?? null }
    }
    return { data: unmarshalMessage(data) as Message, error: null }
  } catch (err) {
    console.error('[datastore/createMessage] Exception:', err)
    return { data: null, error: String(err) }
  }
}

export async function updateMessage(id: string, payload: Partial<Message>): Promise<DatastoreResult<Message>> {
  try {
    const { data, error } = await supabase
      .from('messages')
      .update(marshalMessage(payload))
      .eq('id', id)
      .select()
      .single()
    if (error) {
      console.warn('[datastore/updateMessage] Supabase error:', error?.message || JSON.stringify(error))
      return { data: null, error: error?.message ?? JSON.stringify(error) }
    }
    return { data: unmarshalMessage(data) as Message, error: null }
  } catch (err) {
    console.warn('[datastore/updateMessage] Exception:', err)
    return { data: null, error: String(err) }
  }
}

export async function deleteMessage(id: string): Promise<DatastoreResult<null>> {
  const { error } = await supabase.from('messages').delete().eq('id', id)
  return { data: null, error: error?.message ?? null }
}
