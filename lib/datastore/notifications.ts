// lib/datastore/notifications.ts — Domaine notifications (extrait de lib/datastore.ts, zero changement).
// Point d'entree public : lib/datastore.ts (hub, re-export).

import { supabase } from '../supabase';
import { authFetch } from '@/lib/api/authFetch';
import type { Notification } from '../store';
import { DatastoreResult } from './_shared';

// ─────────────────────────────────────────────────────────────
// NOTIFICATIONS
// ─────────────────────────────────────────────────────────────

export async function fetchNotifications(userId: string): Promise<DatastoreResult<Notification[]>> {
  // Purge automatique des notifications lues (fire & forget). Les alertes
  // exigeant un accusé (R4) sont conservées tant qu'elles ne sont pas acquittées.
  authFetch('/api/notifications/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readOnly: true }),
  }).catch(() => {})

  // Ne charge que les non-lues + les alertes exigeantes non acquittées
  // (même si elles ont été ouvertes/lues).
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .or('read_at.is.null,and(exige_accuse.eq.true,accuse_reception.is.null)')
    .order('sent_at', { ascending: false })
    .limit(100)
  return { data: data as Notification[] | null, error: error?.message ?? null }
}

export async function markNotificationRead(id: string): Promise<DatastoreResult<null>> {
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
  return { data: null, error: error?.message ?? null }
}

export async function markNotificationUnread(id: string): Promise<DatastoreResult<null>> {
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: null })
    .eq('id', id)
  return { data: null, error: error?.message ?? null }
}

export async function accuseNotification(
  id: string,
  accuse: { par: string; le: string; commentaire?: string },
): Promise<DatastoreResult<null>> {
  const { error } = await supabase
    .from('notifications')
    .update({ accuse_reception: accuse, read_at: new Date().toISOString() })
    .eq('id', id)
  return { data: null, error: error?.message ?? null }
}

export async function sendNotification(
  payload: Omit<Notification, 'read_at'>,
): Promise<DatastoreResult<Notification>> {
  // INSERT sans RETURNING volontairement : la politique SELECT de
  // `notifications` ne laisse voir que SES propres notifications. Un délégué
  // qui notifie son chef (ou l'ANACIM qui notifie un exploitant) ne peut donc
  // pas relire la ligne qu'il vient d'insérer : `.select().single()` faisait
  // échouer tout l'INSERT en RLS (42501) et la notification était perdue
  // silencieusement. On construit la ligne côté client avec son id.
  const id = payload.id ?? crypto.randomUUID()
  const sent_at = payload.sent_at ?? new Date().toISOString()
  const { error } = await supabase
    .from('notifications')
    .insert({ ...payload, id, sent_at })
  if (error) console.warn('[notifications] insert refusé :', error.message)
  return {
    data: error ? null : ({ ...payload, id, sent_at } as Notification),
    error: error?.message ?? null,
  }
}
