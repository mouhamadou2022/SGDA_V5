// lib/datastore.ts — SGDA V5 : HUB (point d entree unique).
// Source unique de verite pour tous les acces Supabase.
// R3 : 0 fetch() dans les composants — tout passe ici.
// R4 : implementations reparties en lib/datastore/<domaine>.ts,
// re-exportees ici — les importateurs (`@/lib/datastore`) sont inchanges.
// Socle partage (types + helpers purs) : lib/datastore/_shared.ts.

import { supabase } from './supabase';
import { filtrerDonneesPerimetreExpert } from './certification/perimetreExpertTemporaire';
import type {
  Aerodrome,
  Surveillance,
  Ecart,
  Dossier,
  Utilisateur,
  Planning,
  Certification,
  Homologation,
  ProfilRisque,
  Notification,
  ChecklistItem,
  CodeAcces,
  Exemption,
  Inspecteur,
  Formation,
  Competence,
  KitDocument,
  Message,
  ApiKey,
  RegistreEntry,
  Delegation,
  Enquete,
  ReponseEnquete,
  ChecklistMemoryRecord,
  EvenementSecurite,
} from './store'
import type { PresenceEntry } from './store/presenceSlice'
import type { AuditLog } from './store/auditSlice'
import type { AmdecAnalyse } from './risque/amdecEngine'
import type { ArbreFTA } from './risque/ftaEngine'
import {
  DatastoreResult,
  groupEquipeIds,
  groupSurveillanceEquipeIds,
  normalizeInspecteurCompetences,
  sanitizeEcart,
  unmarshalMessage,
  unmarshalDelegation,
  unmarshalReponseEnquete,
  SURVEILLANCE_COLONNES_LEGERES,
  SURVEILLANCE_COLONNES_LEGERES_SANS_CONFORMITE,
  KIT_DOCUMENT_COLONNES_LEGERES,
} from './datastore/_shared';

export interface InitialData {
  aerodromes: Aerodrome[]
  surveillances: Surveillance[]
  ecarts: Ecart[]
  evenements: EvenementSecurite[]
  fichesPresence: PresenceEntry[]
  auditLogs: AuditLog[]
  dossiers: Dossier[]
  utilisateurs: Utilisateur[]
  plannings: Planning[]
  certifications: Certification[]
  homologations: Homologation[]
  profilsRisque: ProfilRisque[]
  notifications: Notification[]
  checklistItems: ChecklistItem[]
  codesAcces: CodeAcces[]
  formations: Formation[]
  inspecteurs: Inspecteur[]
  competences: Competence[]
  kitDocuments: KitDocument[]
  messages: Message[]
  apiKeys: ApiKey[]
  registreEntries: RegistreEntry[]
  amdecAnalyses: AmdecAnalyse[]
  ftaAnalyses: ArbreFTA[]
  exemptions: Exemption[]
  delegations: Delegation[]
  enquetes: Enquete[]
  reponsesEnquetes: ReponseEnquete[]
  checklistMemory: ChecklistMemoryRecord[]
}

export async function loadInitialData(
  userId: string,
  role: string,
  options?: { acces_temporaire?: { type?: string; surveillance_id?: string } | null },
): Promise<DatastoreResult<InitialData>> {
  try {
    const estScopeExpert = options?.acces_temporaire?.type === 'expert_externe'
    const vide = () => Promise.resolve({ data: [] as any[], error: null as null })
    // `conformite_domaines` peut ne pas encore exister si le lot SQL 04 n'a
    // pas été exécuté : repli automatique sur la liste de colonnes sans elle.
    const chargerSurveillances = async () => {
      const res = await supabase.from('surveillances')
        .select(SURVEILLANCE_COLONNES_LEGERES)
        .order('date_debut', { ascending: false })
      if (res.error && String(res.error.message || '').includes('conformite_domaines')) {
        return supabase.from('surveillances')
          .select(SURVEILLANCE_COLONNES_LEGERES_SANS_CONFORMITE)
          .order('date_debut', { ascending: false })
      }
      return res
    }
    const [
      aerodromesRes,
      surveillancesRes,
      ecartsRes,
      evenementsRes,
      presenceRes,
      auditRes,
      dossiersRes,
      utilisateursRes,
      planningsRes,
      certificationsRes,
      homologationsRes,
      profilsRes,
      notificationsRes,
      codesAccesRes,
      formationsRes,
      inspecteursRes,
      competencesRes,
      kitDocumentsRes,
      messagesRes,
      apiKeysRes,
      planningEquipeRes,
      registreEntriesRes,
      amdecRes,
      ftaRes,
      exemptionsRes,
      delegationsRes,
      enquetesRes,
      reponsesEnquetesRes,
      checklistMemoryRes,
      surveillanceEquipeRes,
    ] = await Promise.all([
      supabase.from('aerodromes').select('*').order('nom'),
      // Chargement allégé : `checklist_hierarchy` et `rapport_html` (~4,8 Mo)
      // sont hydratés ensuite par `ensureSurveillanceDetails` (fond + à l'ouverture).
      chargerSurveillances(),
      supabase.from('ecarts').select('*').order('created_at', { ascending: false }),
      // Événements : chargement initial systématique (sinon seules la mémoire
      // IDB locale et le realtime — s'il est live — les fournissent, et un autre
      // poste ne voit jamais les déclarations). RLS restreint par rôle/aérodrome.
      estScopeExpert ? vide() : supabase.from('evenements_securite').select('*').order('date', { ascending: false }).limit(500),
      // Présences + audit : mêmes orphelins que les événements (jamais chargés
      // au démarrage). RLS restreint la lecture (audit : admin uniquement).
      estScopeExpert ? vide() : supabase.from('presence_entries').select('*').order('signature_date', { ascending: false }).limit(2000),
      estScopeExpert ? vide() : supabase.from('audit_logs').select('*').order('date', { ascending: false }).limit(200),
      estScopeExpert ? vide() : supabase.from('dossiers')
        .select('*')
        .or('statut.is.null,statut.in.(en_attente,en_cours,termine)')
        .order('date_limite', { ascending: true })
        .limit(2000),
      supabase.from('utilisateurs').select('*').order('nom'),
      supabase.from('plannings').select('*').order('date_debut', { ascending: false }),
      supabase.from('certifications').select('*'),
      supabase.from('homologations').select('*'),
      supabase.from('profils_risque').select('*'),
      supabase.from('notifications').select('*').eq('user_id', userId).order('sent_at', { ascending: false }).limit(50),
      estScopeExpert ? vide() : supabase.from('codes_acces').select('*'),
      estScopeExpert ? vide() : supabase.from('formations').select('*').order('date', { ascending: false }),
      supabase.from('inspecteurs').select('*').is('deleted_at', null).order('nom'),
      estScopeExpert ? vide() : supabase.from('competences').select('*'),
      // Documents techniques du Kit : métadonnées + extraits citables (~0,4 Mo).
      // `contenu_complet` (~4,5 Mo) est chargé à la demande par le RAG/les agents.
      supabase.from('kit_documents').select(KIT_DOCUMENT_COLONNES_LEGERES).order('created_at', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('messages').select('*').or(`from_id.eq.${userId},to_id.eq.${userId}`).order('created_at', { ascending: false }).limit(200),
      // Clés API : réservées à l'admin (RLS) — inutile de lancer la requête pour les autres rôles.
      role === 'admin' && !estScopeExpert
        ? supabase.from('api_keys').select('*').order('service').order('fallback_order')
        : vide(),
      supabase.from('planning_equipe').select('*'),
      estScopeExpert ? vide() : supabase.from('registre_entries').select('*').order('date_entree', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('amdec_analyses').select('*').order('updated_at', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('fta_analyses').select('*').order('updated_at', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('exemptions').select('*').order('updated_at', { ascending: false }),
      supabase.from('delegations').select('*').order('assigne_le', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('enquetes').select('*').order('updated_at', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('reponses_enquetes').select('*').order('submitted_at', { ascending: false }),
      estScopeExpert ? vide() : supabase.from('checklist_memory').select('*').order('updated_at', { ascending: false }).limit(5000),
      supabase.from('surveillance_equipe').select('*'),
    ])

    const planningsData = (planningsRes.data ?? []) as Planning[]
    const equipeRows = (planningEquipeRes?.data ?? []) as { planning_id: string; utilisateur_id: string }[]
    const planningsAvecEquipe = groupEquipeIds(planningsData, equipeRows)
    // Équipe de surveillance : source de vérité = table junction. Sans cette
    // jointure, l'UI affiche « Équipe non désignée » / « 0 inspecteur(s) ».
    const surveillancesAvecEquipe = groupSurveillanceEquipeIds(
      (surveillancesRes.data ?? []) as unknown as Surveillance[],
      (surveillanceEquipeRes?.data ?? []) as { surveillance_id: string; utilisateur_id: string }[],
    )

    const errors = [
      aerodromesRes.error,
      surveillancesRes.error,
      ecartsRes.error,
      evenementsRes.error,
      presenceRes.error,
      auditRes.error,
      dossiersRes.error,
      utilisateursRes.error,
      planningsRes.error,
      surveillanceEquipeRes?.error,
      certificationsRes.error,
      homologationsRes.error,
      profilsRes.error,
      notificationsRes.error,
      codesAccesRes?.error,
      formationsRes.error,
      inspecteursRes.error,
      competencesRes.error,
      kitDocumentsRes.error,
      messagesRes?.error,
      apiKeysRes?.error,
      registreEntriesRes?.error,
    ].filter(Boolean)

    if (errors.length > 0) {
      console.error('[datastore] Erreurs chargement initial:', errors)
    }

    // Créer une fonction interne pour calculer les profils manquants
    const aerodromes = (aerodromesRes.data ?? []) as Aerodrome[];
    const profilsExistants = ((profilsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
      const brut = row as unknown as ProfilRisque & { conformite_continue?: unknown }
      return {
        ...brut,
        conformiteContinue: brut.conformiteContinue ?? (brut.conformite_continue as ProfilRisque['conformiteContinue']),
      }
    }) as ProfilRisque[];
    const profilsMap = new Map(profilsExistants.map(p => [p.aerodrome_id, p]));
    const nouveauxProfils: ProfilRisque[] = [];

    // Importer une seule fois hors de la boucle
    const { calculerProfilInitial, construireRefsFlotte } = await import('@/lib/risque/initialProfile');
    const refsFlotte = construireRefsFlotte(aerodromes, Object.fromEntries(profilsMap));
    const upsertPromises = aerodromes
      .filter(a => !profilsMap.has(a.id))
      .map(async (aero) => {
        try {
          const result = calculerProfilInitial(aero as Aerodrome, refsFlotte);
          // `onConflict: 'aerodrome_id'` : sans lui, PostgREST insère (pas d'`id`
          // dans le payload) et la contrainte unique sur aerodrome_id renvoie 409.
          await supabase.from('profils_risque').upsert(result.profil, { onConflict: 'aerodrome_id' });
          console.log(`[Datastore] Profil calculé pour ${aero.code_oaci}`);
          return result.profil;
        } catch (err) {
          console.error(`[Datastore] Erreur calcul profil pour ${aero.code_oaci}:`, err);
          return null;
        }
      });
    const resolved = await Promise.all(upsertPromises);
    nouveauxProfils.push(...resolved.filter(Boolean) as ProfilRisque[]);

    const donneesInitiales = {
        aerodromes: aerodromes,
        surveillances: surveillancesAvecEquipe as Surveillance[],
        ecarts: ((ecartsRes.data ?? []) as Ecart[]).map(sanitizeEcart),
        evenements: (evenementsRes.data ?? []) as EvenementSecurite[],
        fichesPresence: (presenceRes.data ?? []) as PresenceEntry[],
        auditLogs: (auditRes.data ?? []) as AuditLog[],
        dossiers: (dossiersRes.data ?? []) as Dossier[],
        utilisateurs: (utilisateursRes.data ?? []) as Utilisateur[],
        plannings: planningsAvecEquipe,
        certifications: (certificationsRes.data ?? []) as Certification[],
        homologations: (homologationsRes.data ?? []) as Homologation[],
        profilsRisque: [...profilsExistants, ...nouveauxProfils],
        notifications: (notificationsRes.data ?? []) as Notification[],
        checklistItems: [],
        codesAcces: (codesAccesRes.data ?? []) as CodeAcces[],
        formations: (formationsRes.data ?? []) as Formation[],
        inspecteurs: ((inspecteursRes.data ?? []) as any[]).map(ins => {
          const normalise = normalizeInspecteurCompetences(ins)
          // Si l'inspecteur n'a pas de compétences dans le JSONB (Path B),
          // les récupérer depuis la table competences séparée
          if ((!normalise.competences || normalise.competences.length === 0) && competencesRes.data) {
            const comps = (competencesRes.data as any[]).filter(c => c.inspecteur_id === ins.id)
            if (comps.length > 0) normalise.competences = comps
          }
          return normalise
        }),
        competences: [], // fusionné dans inspecteurs, plus besoin séparément
        kitDocuments: (kitDocumentsRes.data ?? []) as unknown as KitDocument[],
        messages: (messagesRes?.data ?? []).map(unmarshalMessage) as Message[],
        apiKeys: (apiKeysRes?.data ?? []) as ApiKey[],
        registreEntries: (registreEntriesRes?.data ?? []) as RegistreEntry[],
        amdecAnalyses: (amdecRes?.data ?? []) as AmdecAnalyse[],
        ftaAnalyses: (ftaRes?.data ?? []) as ArbreFTA[],
        exemptions: (exemptionsRes?.data ?? []) as Exemption[],
        delegations: ((delegationsRes?.data ?? []) as any[]).map(unmarshalDelegation),
        enquetes: (enquetesRes?.data ?? []) as Enquete[],
        reponsesEnquetes: ((reponsesEnquetesRes?.data ?? []) as any[]).map(unmarshalReponseEnquete),
        checklistMemory: (checklistMemoryRes?.data ?? []) as ChecklistMemoryRecord[],
    }
    const scope = options?.acces_temporaire?.type === 'expert_externe'
      ? filtrerDonneesPerimetreExpert(donneesInitiales, options.acces_temporaire.surveillance_id)
      : donneesInitiales
    return {
      data: scope,
      error: null,
    }
  } catch (err) {
    return { data: null, error: String(err) }
  }
}


// ─────────────────────────────────────────────────────────────
// RE-EXPORTS DES DOMAINES (surface publique inchangee)
// ─────────────────────────────────────────────────────────────
export * from './datastore/messages';
export * from './datastore/exemptions';
export * from './datastore/delegations';
export * from './datastore/enquetes';
export * from './datastore/aerodromes';
export * from './datastore/surveillances';
export * from './datastore/ecarts';
export * from './datastore/checklist';
export * from './datastore/plannings';
export * from './datastore/utilisateurs';
export * from './datastore/kitDocuments';
export * from './datastore/notifications';
export * from './datastore/presence';
export * from './datastore/audit';
export * from './datastore/historiqueEcarts';
export * from './datastore/selfAssessments';
export * from './datastore/preparationExploitant';
export * from './datastore/campagnesAutoEvaluation';
export * from './datastore/regulatoryUpdates';
export * from './datastore/checklistAudit';
export * from './datastore/interopConnecteurs';
export * from './datastore/iaFeedbacks';
export * from './datastore/iaModeles';
export * from './datastore/profilsRisque';
export * from './datastore/certifications';
export * from './datastore/homologations';
export * from './datastore/fichiers';
export * from './datastore/registre';
export * from './datastore/amdecFta';
export * from './datastore/realtime';
export * from './datastore/inspecteurs';
export * from './datastore/formations';
export * from './datastore/evenements';
export * from './datastore/competences';
export * from './datastore/codesAcces';
export * from './datastore/apiKeys';
export * from './datastore/dossiers';
export * from './datastore/checklistTemplates';
export * from './datastore/checklistMemory';
export * from './datastore/feedbackRisque';
export * from './datastore/appSettings';
export * from './datastore/userModules';
export type { DatastoreResult } from './datastore/_shared';
export { sanitizeEcart } from './datastore/_shared';
