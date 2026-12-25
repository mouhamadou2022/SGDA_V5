import { authFetch } from '@/lib/api/authFetch'
// lib/store/workflowSlice.ts — Phase 2 (monolithe modulaire) + Phase 3 (saga)
// SAGA de coordination des statuts surveillance : les mutations awaited
// inter-tranches (updateSurveillance, addEcart, updateEcart,
// updateDelegation) sont le MÉTIER de cette tranche — les convertir en
// événements fire-and-forget casserait la persistance awaited (la
// transmission doit finir d'écrire avant de continuer). Toute la logique
// pure est extraite dans lib/workflow/ (extractionEcarts,
// reglesSignature, conversionEcarts) et testée isolément ; ici ne reste
// que l'orchestration.
// Lectures inter-slices via get() (autorisées). Notifications + sync
// planning via ÉVÉNEMENTS (storeEvents).

import type { StateCreator } from 'zustand'
import type { AppStore, Ecart } from '../store'
import type { Surveillance } from './surveillancesSlice'
import type { SignatureInfo } from '../store'
import type { EcartRedaction } from './ecartsRedactionSlice'
import * as datastore from '../datastore'
import { calculerDelaisEcart, normaliserIdEcart, normaliserNiveauEcart } from '../flux'
import { storeEvents } from './eventBus'
import type { EvaluationSGS } from '@/types/checklist'
// (EcartRedaction/Ecart déjà importés ci-dessus pour le typage strict
// des réparations — remplace les `any` historiques.)
import { registreUtils } from '../registreUtils'
// Logique pure extraite (saga mince) — voir lib/workflow/.
import { extractEcartsFromRapportHtml } from '../workflow/extractionEcarts'
import { fusionnerSignatures, evaluerAvancement, buildPatchSignatureDelegation } from '../workflow/reglesSignature'
import {
  checklistsUtilisees,
  estChecklistSignee,
  estToutesChecklistsSignees,
  signaturesChecklist,
  resoudreSignataireChecklist,
  signatureAutorisee,
  LIBELLES_CHECKLISTS_SIGNATURE,
  type ChecklistSignatureKind,
  type ContexteSignaturesChecklist,
} from '../workflow/signaturesChecklists'
import { buildEcartOfficiel } from '../workflow/conversionEcarts'
import { etapeEcartsSansObjet } from '../workflow/ecartsRequis'
import { garantirReferenceEcartUnique } from '../surveillanceUtils'
import { qualiteCompte } from '../domaines'
import { calculerScoreChecklist } from '../workflow/scoreChecklist'
import { calculerConformiteDomaines } from '../workflow/conformiteContinue'
import { construireMaturiteContinue } from '../sgs/maturiteContinue'
import { codeSgsPourMission } from '../sgs/ciblage'
import { signatairesRequisRapportEtendus } from '../certification/expertsExternes'

/**
 * Boucle de feedback AERORISQ d'une checklist clôturée : échantillon ML
 * labellisé terrain (ml_samples) + recalibrage poids/décisions.
 * Deux chemins peuvent clôturer une checklist — `signerChecklistSurveillance`
 * (chemin réel de l'UI) et `passerEtapeSuivante` (legacy). La boucle n'était
 * branchée que sur le second : `ml_samples` restait vide en production, donc
 * benchmark et modèles ML (Random Forest, XGBoost…) ne pouvaient jamais
 * s'entraîner. Centralisée ici pour qu'aucun chemin ne l'oublie.
 * Best-effort : jamais bloquant pour la signature.
 */
function lancerFeedbackChecklist(surveillanceId: string): void {
  setTimeout(async () => {
    try {
      const { checklistFeedbackEngine } = await import('@/lib/ia/agents/checklistFeedbackEngine')
      if (!checklistFeedbackEngine.isReady()) {
        // L'init ne charge que des caches (IndexedDB) : s'il échoue (mode privé,
        // quota), l'échantillon doit quand même être enregistré.
        try { await checklistFeedbackEngine.init() } catch { /* cache indisponible */ }
      }
      await checklistFeedbackEngine.ingestSurveillanceResults(surveillanceId)
    } catch (err) {
      console.warn('[feedback-checklist] Erreur feedback AERORISQ:', err)
    }
  }, 0)
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface WorkflowSlice {
  /**
   * Point d'entrée UNIQUE pour toute signature de checklist (standard, suivi
   * écarts, PAC, évaluation SGS). Fusionne les signatures, fait avancer les
   * délégations du signataire et décide de l'avancement du statut selon la
   * portée : SGS seul → signature SGS suffisante ; portée mixte → SGS ET
   * standard requis ; sans portée → avancement direct (types dédiés).
   */
  signerChecklistSurveillance: (
    surveillanceId: string,
    opts: {
      signataire_id: string
      signataire_nom: string
      signature_url: string
      score_global?: number
      marque_sgs?: boolean
      /** Checklist signée : standard par défaut (compatibilité), suivi_ecarts, pac ou sgs. */
      checklist?: ChecklistSignatureKind | 'sgs'
    }
  ) => Promise<{ ok: boolean; avancee: boolean; raison?: string }>
  passerEtapeSuivante: (surveillanceId: string) => Promise<{ ok: boolean; raison?: string }>
  peutPasserEtape: (surveillanceId: string) => { peut: boolean; raison?: string }
  verifierAvantTransmission: (surveillanceId: string) => {
    ok: boolean
    checklistSignee: boolean
    ecartsTraites: boolean
    rapportSigne: boolean
    lettreSigneeDG: boolean
    manquants: string[]
  }
  getProchaineEtape: (surveillance: Surveillance) => {
    type: 'checklist' | 'ecarts' | 'rapport' | 'lettre' | 'transmission' | null
    label: string
  }
  addSignature: (surveillanceId: string, type: string, signature: SignatureInfo) => void
  /**
   * Répare les écarts manquants pour une surveillance déjà transmise :
   * lit les ecartsRedaction (IDB du navigateur) ou Supabase ecarts_redaction
   * et crée les écarts officiels manquants dans la table ecarts.
   */
  reparerEcartsManquants: (surveillanceId: string) => Promise<{ repaired: number; message: string }>
  reparerEcartsTransmisPourAerodrome: (aerodromeId: string) => Promise<{ repaired: number; surveillances: number }>
  /**
   * Rattrapage one-shot (bug Saint-Louis) : signatures SGS déjà posées dont
   * la maturité n'a jamais été reportée. Idempotent (divergents seuls).
   */
  reparerMaturiteSGSNonReportee: () => Promise<number>
}

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createWorkflowSlice)
// ─────────────────────────────────────────────────────────────

export const createWorkflowSlice: StateCreator<AppStore, [], [], WorkflowSlice> = (set, get) => ({
      addSignature: (surveillanceId: string, type: string, signature: SignatureInfo) => {
        set((state) => {
          const surveillance = state.surveillances.find(s => s.id === surveillanceId)
          if (!surveillance) return state
          const field = `signatures_${type}` as keyof Surveillance
          const currentSignatures = (surveillance[field] as SignatureInfo[] | undefined) || []
          if (currentSignatures.some((s: SignatureInfo) => s.signataire_id === signature.signataire_id)) {
            return state
          }
          const updatedSurveillance = {
            ...surveillance,
            [field]: [...currentSignatures, signature]
          }
          return {
            surveillances: state.surveillances.map(s => 
              s.id === surveillanceId ? updatedSurveillance : s
            )
          }
        })
      },

      // ─── Réparation des écarts manquants (surveillances déjà transmises) ──────
      reparerEcartsManquants: async (surveillanceId) => {
        let surveillance = get().surveillances.find(s => s.id === surveillanceId)
        if (!surveillance) return { repaired: 0, message: 'Surveillance introuvable' }
        // `rapport_html` est chargé à la demande : l'hydrater avant de tenter
        // de reconstruire les écarts depuis le rapport.
        if (surveillance.rapport_html === undefined) {
          await get().ensureSurveillanceDetails(surveillanceId)
          surveillance = get().surveillances.find(s => s.id === surveillanceId) || surveillance
        }

        // 1. Chercher les ecartsRedaction — store IDB en priorité, sinon Supabase
        // any[] volontaire : 3 sources hétérogènes (entités store, lignes
        // partielles Supabase, partiels extraits du HTML) unifiées plus bas
        // avec fallbacks et casts explicites.
        let ecartsRedaction: any[] = get().ecartsRedaction.filter(
          (e: any) => e.surveillance_id === surveillanceId
        )
        if (ecartsRedaction.length === 0) {
          console.log('[reparerEcartsManquants] Store vide, tentative Supabase ecarts_redaction...')
          ecartsRedaction = await datastore.fetchEcartsRedactionBySurveillance(surveillanceId)
        }
        if (ecartsRedaction.length === 0) {
          ecartsRedaction = extractEcartsFromRapportHtml(surveillance)
          if (ecartsRedaction.length > 0) {
            console.log('[reparerEcartsManquants] Écarts reconstruits depuis le rapport signé')
          }
        }
        if (ecartsRedaction.length === 0) {
          return { repaired: 0, message: 'Aucun brouillon d\'écart trouvé (ni store, ni Supabase, ni rapport signé).' }
        }

        // 2. Écarts officiels déjà existants pour cette surveillance
        const existingIds  = new Set(get().ecarts.filter((e: any) => e.surveillance_id === surveillanceId).map((e: any) => e.id))
        const existingRefs = new Set(get().ecarts.filter((e: any) => e.surveillance_id === surveillanceId).map((e: any) => e.reference))
        // L'index unique `ecarts(reference)` est global : une référence déjà
        // prise par une autre surveillance doit être décalée, pas bloquer la réparation.
        const referencesUtilisees = new Set(get().ecarts.map((e: any) => String(e.reference || '')))

        const now = new Date().toISOString()

        let repaired = 0
        const errors: string[] = []

        for (const er of ecartsRedaction) {
          if (existingIds.has(er.id) || existingRefs.has(er.reference)) continue

          const referenceVoulue = er.reference || `${new Date().getFullYear()}-REP-${String(repaired + 1).padStart(2, '0')}`
          const referenceUnique = garantirReferenceEcartUnique(referenceVoulue, referencesUtilisees)

          // Barème et identifiants via le contrat de flux (lib/flux.ts).
          const ecartId = normaliserIdEcart(er.id, () => crypto.randomUUID())
          const niveau  = normaliserNiveauEcart(er.niveau || (er as { niveau_risque?: string }).niveau_risque) as Ecart['niveau_risque']
          const delais  = calculerDelaisEcart(niveau)

          const newEcart: Ecart = {
            id:                    ecartId,
            aerodrome_id:          surveillance.aerodrome_id || '',
            surveillance_id:       surveillanceId,
            domaine:               er.domaine || surveillance.portee?.[0] || 'SGS',
            reference:             referenceUnique,
            ref_reglementaire:     er.ref_reglementaire || '',
            libelle:               er.libelle || '',
            niveau_risque:         niveau,
            cellule_risque_oaci:   er.cellule_risque_oaci,
            probabilite_risque:    er.probabilite_risque,
            gravite_risque:        er.gravite_risque,
            justification_risque_ia: er.justification_risque_ia,
            cellule_ia_suggeree:   er.cellule_ia_suggeree,
            statut:                'pac_attendu',
            delai_pac:             delais.delai_pac,
            delai_regularisation:  delais.delai_regularisation,
            inspecteur_ref_id:     surveillance.chef_id || '',
            created_at:            er.created_at || now,
            updated_at:            now,
          }

          // Ajouter au store local
          set((state: any) => ({ ecarts: [...state.ecarts, newEcart] }))

          // Persister dans Supabase
          const result = await datastore.createEcart(newEcart)
          if (result.error) {
            errors.push(`${newEcart.reference}: ${result.error}`)
            console.error('[reparerEcartsManquants] createEcart error:', result.error)
          } else {
            repaired++
            referencesUtilisees.add(referenceUnique)
            existingRefs.add(referenceUnique)
            if (referenceUnique !== er.reference) {
              get().updateEcartRedaction(er.id, { reference: referenceUnique })
              void datastore.updateEcartRedactionReference(er.id, referenceUnique)
            }
          }
        }

        const msg = errors.length > 0
          ? `${repaired} écart(s) réparé(s). Erreurs: ${errors.join(', ')}`
          : `${repaired} écart(s) récupéré(s) et enregistré(s) en Supabase.`
        console.log('[reparerEcartsManquants]', msg)
        return { repaired, message: msg }
      },

      reparerEcartsTransmisPourAerodrome: async (aerodromeId) => {
        if (!aerodromeId) return { repaired: 0, surveillances: 0 }

        const surveillancesAReparer = get().surveillances.filter(s => {
          if (s.aerodrome_id !== aerodromeId) return false
          if (!['transmise', 'archivee'].includes(s.statut)) return false
          const aUnRapport = !!(s.rapport_html || s.rapport_fichier_url || s.rapport_sig_url || s.rapport_pdf_url || s.rapport_type === 'redige' || s.rapport_sections)
          const aDesEcartsOfficiels = get().ecarts.some(e => e.surveillance_id === s.id)
          return aUnRapport && !aDesEcartsOfficiels
        })

        let repaired = 0
        for (const surveillance of surveillancesAReparer) {
          const result = await get().reparerEcartsManquants(surveillance.id)
          repaired += result.repaired
        }

        return { repaired, surveillances: surveillancesAReparer.length }
      },

      signerChecklistSurveillance: async (surveillanceId, opts) => {
        const fresh = get().surveillances.find(s => s.id === surveillanceId)
        if (!fresh) return { ok: false, avancee: false, raison: 'Surveillance introuvable' }

        // R3 — qualité verrouillée : observateurs (stagiaires, cadres) ne
        // signent pas. Seuls titulaires et principaux signent.
        {
          const st = get()
          const compte = (st.utilisateurs || []).find(u => u.id === opts.signataire_id)
          if (qualiteCompte(st.inspecteurs || [], compte) === 'observateur') {
            return { ok: false, avancee: false, raison: 'Signature réservée aux inspecteurs titulaires et principaux (observateurs exclus)' }
          }
        }

        // Logique pure (lib/workflow/reglesSignature) — la saga ne fait
        // qu'orchestrer les écritures awaited.
        const now = new Date().toISOString()
        const kind: ChecklistSignatureKind | 'sgs' =
          opts.checklist || (opts.marque_sgs ? 'sgs' : 'standard')
        const checklistsAvant = checklistsUtilisees(fresh, get().ecarts)

        // Toutes les signatures de checklists vivent dans `signatures_checklist`,
        // discriminées par `checklist` (absent = standard pour les anciennes
        // signatures). Un même inspecteur peut ainsi signer plusieurs onglets
        // sans écraser ses signatures précédentes, et la persistance Supabase
        // reste compatible sans migration de colonne.
        const allSigs = fusionnerSignatures(
          fresh.signatures_checklist,
          { ...opts, checklist: kind },
          now,
        )
        const updateData: Partial<Surveillance> = { signatures_checklist: allSigs }

        // C3 = score de conformité de la checklist standard (calculé sur la
        // hiérarchie complète : un délégué ne voit que son sous-ensemble et ne
        // doit jamais écraser le score global avec sa vue partielle).
        if (kind === 'standard' || !checklistsAvant.includes('standard')) {
          const stScore = get()
          const hierarchieComplete = fresh.checklist_hierarchy?.length
            ? fresh.checklist_hierarchy
            : stScore.checklistHierarchy?.[surveillanceId]
          if (Array.isArray(hierarchieComplete) && hierarchieComplete.length > 0) {
            const statsScore = calculerScoreChecklist(
              hierarchieComplete,
              stScore.inspecteurs || [],
              stScore.utilisateurs || [],
            )
            if (Number.isFinite(statsScore.score)) updateData.score_global = statsScore.score
            const conformite = calculerConformiteDomaines(
              hierarchieComplete,
              stScore.inspecteurs || [],
              stScore.utilisateurs || [],
            )
            if (Object.keys(conformite.domaines).length > 0) {
              updateData.conformite_domaines = conformite.domaines
            }
          } else if (typeof opts.score_global === 'number' && Number.isFinite(opts.score_global)) {
            updateData.score_global = opts.score_global
          }
        }
        if (opts.marque_sgs) updateData.sgs_evaluation_signee_le = now

        // Toutes les personnes déléguées QUALIFIÉES doivent avoir signé pour
        // avancer (les observateurs ne sont jamais délégables - leurs
        // délégations résiduelles éventuelles ne bloquent pas).
        // Le store local peut être incomplet (hydratation partielle / session
        // d'un délégué) : on recharge les délégations de la surveillance depuis
        // Supabase et on fusionne avant de calculer les signataires requis.
        // Sans cela, le statut pouvait passer à `checklist_signee` alors qu'un
        // autre délégué n'avait pas encore signé (blocage de son périmètre).
        let delegations = get().getDelegationsBySurveillance(surveillanceId)
        try {
          const remote = await datastore.fetchDelegations()
          if (!remote.error && Array.isArray(remote.data)) {
            const parId = new Map(delegations.map(d => [d.id, d] as const))
            for (const d of remote.data) {
              if (d.surveillance_id === surveillanceId) parId.set(d.id, d)
            }
            delegations = Array.from(parId.values())
          }
        } catch {
          // best-effort : on garde les délégations du store
        }
        const stQualite = get()
        const delegatedIds = [...new Set(
          delegations
            .map(d => d.assigne_a)
            .filter(Boolean)
            .filter(id => {
              const compte = (stQualite.utilisateurs || []).find(u => u.id === id)
              // Compte absent du store (chargement partiel) : ne jamais
              // l'exclure silencieusement des signataires requis.
              if (!compte) return true
              return qualiteCompte(stQualite.inspecteurs || [], compte) !== 'observateur'
            }),
        )]
        // Le chef d'équipe signe aussi sa part (ses domaines non délégués) :
        // sans lui, la surveillance avançait dès que les seuls délégués avaient
        // signé alors que SES domaines restaient à 0 %. On ne l'exige que
        // lorsqu'il y a des délégations - le flux standard sans délégation
        // garde son comportement d'origine.
        if (delegations.length > 0 && fresh.chef_id && !delegatedIds.includes(fresh.chef_id)) {
          const compteChef = (stQualite.utilisateurs || []).find(u => u.id === fresh.chef_id)
          if (!compteChef || qualiteCompte(stQualite.inspecteurs || [], compteChef) !== 'observateur') {
            delegatedIds.push(fresh.chef_id)
          }
        }

        const contexteSignatures: ContexteSignaturesChecklist = {
          utilisateurs: stQualite.utilisateurs,
          inspecteurs: stQualite.inspecteurs,
          ecarts: stQualite.ecarts,
          delegations,
        }
        const utiliseStandard = checklistsAvant.includes('standard')
        const utiliseSuivi = checklistsAvant.includes('suivi_ecarts')
        const utilisePac = checklistsAvant.includes('pac')
        const attenduSuivi = utiliseSuivi ? resoudreSignataireChecklist(fresh, 'suivi_ecarts', contexteSignatures) : null
        const attenduPac = utilisePac ? resoudreSignataireChecklist(fresh, 'pac', contexteSignatures) : null

        if (kind === 'suivi_ecarts' && attenduSuivi && !signatureAutorisee(attenduSuivi, opts.signataire_id)) {
          return {
            ok: false,
            avancee: false,
            raison: `Signature du suivi des écarts réservée à : ${attenduSuivi.libelle}`,
          }
        }
        if (kind === 'pac' && attenduPac && !signatureAutorisee(attenduPac, opts.signataire_id)) {
          return {
            ok: false,
            avancee: false,
            raison: `Signature de la mise en œuvre PAC réservée à : ${attenduPac.libelle}`,
          }
        }

        const signaturesStandardApres = signaturesChecklist({ signatures_checklist: allSigs }, 'standard')
        const signaturesSuiviApres = signaturesChecklist({ signatures_checklist: allSigs }, 'suivi_ecarts')
        const signaturesPacApres = signaturesChecklist({ signatures_checklist: allSigs }, 'pac')

        const decision = evaluerAvancement({
          statut: fresh.statut,
          portee: fresh.portee || [],
          delegatedIds,
          signatures: signaturesStandardApres,
          signaturesSuivi: signaturesSuiviApres,
          signaturesPac: signaturesPacApres,
          utiliseStandard,
          utiliseSuivi,
          utilisePac,
          signataireSuiviRequis: attenduSuivi?.requisId ?? null,
          signatairesSuiviAutorises: attenduSuivi?.autorises ?? [],
          signatairePacRequis: attenduPac?.requisId ?? null,
          signatairesPacAutorises: attenduPac?.autorises ?? [],
          marqueSgs: !!opts.marque_sgs,
          sgsEvaluationPrepa: fresh.sgs_evaluation_prepa,
          sgsEvaluationSigneeLe: fresh.sgs_evaluation_signee_le,
          scoreGlobalExistant: fresh.score_global,
          scoreGlobalPropose: kind === 'standard' ? opts.score_global : null,
          // Si la signature courante est SGS, `marqueSgs` ci-dessus suffit ;
          // les signatures standard restent isolées par leur tag.
        })

        // Étape « écarts » sans objet (aucun item NS/NV, aucun écart déjà
        // rédigé, aucun élément SGS à traiter) : on franchit directement
        // `ecarts_signes`. Sans cela, la surveillance reste bloquée sur une
        // étape qui ne peut produire ni écart ni signature (impasse).
        let ecartsSansObjet = false
        if (decision.peutAvancer) {
          const st = get()
          // Le saut d'étape ne concerne que la checklist STANDARD (ou SGS
          // seule). Pour `suivi_ecarts` / `mise_oeuvre_pac`, les items vivent
          // dans checklist_suivi_ecarts / checklist_pac : la hiérarchie
          // standard est vide et ne doit pas être interprétée comme « 0 écart ».
          const portee = fresh.portee || []
          const isSgsOnly = portee.length === 1 && portee[0] === 'SGS'
          const typeChecklistStandard = !['suivi_ecarts', 'mise_oeuvre_pac'].includes(fresh.type)
          // Source live (map d'édition) prioritaire : la hiérarchie persistée
          // sur la surveillance peut être en retard d'un cycle d'écriture.
          const hierarchyItems = st.getChecklistItemsFromHierarchy(surveillanceId)
          const itemsNSNV = hierarchyItems.filter(i => i.resultat === 'NS' || i.resultat === 'NV').length
          const checklistStandardRenseignee = hierarchyItems.length > 0 || isSgsOnly
          if (typeChecklistStandard && checklistStandardRenseignee) {
            const ecartsDraft = (st.ecartsRedaction || [])
              .filter(e => e.surveillance_id === surveillanceId).length
            const ecartsOfficiels = (st.ecarts || [])
              .filter(e => e.surveillance_id === surveillanceId).length
            ecartsSansObjet = etapeEcartsSansObjet({
              itemsNSNV,
              ecartsCount: ecartsDraft + ecartsOfficiels,
              sgsEvaluation: fresh.sgs_evaluation_prepa,
              sgsEcartsSignesLe: fresh.sgs_ecarts_signes_le,
            })
          }
          updateData.statut = ecartsSansObjet ? 'ecarts_signes' : 'checklist_signee'
          if (ecartsSansObjet) {
            // La hiérarchie complète doit rester persistée pour le rapport et
            // le portail exploitant (même rôle que dans passerEtapeSuivante).
            const hierarchy = st.checklistHierarchy?.[surveillanceId]
            if (hierarchy && hierarchy.length > 0) {
              updateData.checklist_hierarchy = hierarchy
            }
          }
        }

        // La progression de la checklist n'était jamais persistée : les cartes
        // de surveillance (SurveillanceCard) affichaient 0 % même sur une
        // checklist signée à 100 %, et l'archivage/registre héritait de 0.
        // On persiste la valeur calculée quand elle progresse (jamais de
        // régression d'une valeur déjà enregistrée).
        {
          const calculee = get().calculerProgression(surveillanceId)
          if (calculee > (fresh.progression ?? 0)) updateData.progression = calculee
        }

        // Date réelle de début = moment où la surveillance est exécutée par le
        // chef d'équipe (sa signature de checklist fait foi). Repli sur la
        // dernière signature si le chef n'est pas signataire (ex. SGS seul).
        {
          const toutesSignatures = [
            ...signaturesStandardApres,
            ...signaturesSuiviApres,
            ...signaturesPacApres,
          ]
          const signatureChef = toutesSignatures.find(s => s.signataire_id === fresh.chef_id)
          if (signatureChef?.date_signature) {
            updateData.date_debut = signatureChef.date_signature
          } else if (decision.peutAvancer) {
            const derniereSignature = allSigs[allSigs.length - 1]
            if (derniereSignature?.date_signature) updateData.date_debut = derniereSignature.date_signature
          }
        }

        await get().updateSurveillance(surveillanceId, updateData)

        // Checklist réellement clôturée : alimenter la boucle d'apprentissage
        // (échantillon ML + recalibrage). Avant, seule passerEtapeSuivante le
        // faisait, or la signature de l'UI passe par ici → ml_samples restait
        // vide et les modèles ML ne s'entraînaient jamais.
        if (decision.peutAvancer) lancerFeedbackChecklist(surveillanceId)

        if (ecartsSansObjet) {
          storeEvents.emit('notification:envoyer', {
            user_id: opts.signataire_id || get().user?.id || '',
            type: 'success',
            title: 'Aucun écart à rédiger',
            message: 'La checklist ne comporte aucun item NS/NV : l\'étape « écarts » est franchie automatiquement, la surveillance passe au rapport.',
            canal: 'in_app',
          })
        }

        // Report maturité SGS → aérodrome (SOURCE UNIQUE) : toute signature
        // marquée SGS avec une évaluation persistée met à jour maturite_sgs +
        // maturite_sgs_detaille. updateAerodrome émet le recalcul (C1) via bus,
        // d'où profil, module aérodrome et portail suivent automatiquement.
        // Sans ceci, N1→N3 restait invisible partout (bug Saint-Louis).
        if (opts.marque_sgs) {
          const survSgs = get().surveillances.find(s => s.id === surveillanceId)
          const prepa = survSgs?.sgs_evaluation_prepa as EvaluationSGS | null | undefined
          if (prepa && typeof prepa.scoreGlobal === 'number') {
            const aeroId = fresh.aerodrome_id
            const aero = (get().aerodromes || []).find(a => a.id === aeroId)
            const maturite = construireMaturiteContinue(
              (aero?.maturite_sgs_detaille as never) || null,
              prepa,
              {
                date: prepa.date || now,
                evaluePar: opts.signataire_nom || prepa.inspecteurNom || '',
                surveillanceId,
                source: codeSgsPourMission(survSgs?.type),
              },
            )
            await get().updateAerodrome(aeroId, {
              maturite_sgs: maturite.scoreGlobal,
              maturite_sgs_detaille: maturite as never,
            })
          }
        }

        // Avancement automatique des délégations du signataire : uniquement
        // lors de la signature de la checklist standard (les délégations
        // portent sur les domaines de la checklist standard).
        if (kind === 'standard') {
          const patchDelegation = buildPatchSignatureDelegation(opts.signature_url, now)
          delegations
            .filter(d => d.assigne_a === opts.signataire_id)
            .forEach(d => {
              get().updateDelegation(d.id, patchDelegation)
            })
        }

        return { ok: true, avancee: decision.peutAvancer, raison: decision.raison }
      },

      /**
       * Rattrapage one-shot (bug Saint-Louis) : signatures SGS déjà posées
       * dont la maturité n'a jamais été reportée à l'aérodrome (ancien code
       * par chemin + id OACI au lieu de l'id). Idempotent : par aérodrome,
       * seule la signature la plus récente est appliquée, et seulement si
       * divergente. Retourne le nombre d'aérodromes réparés.
       */
      reparerMaturiteSGSNonReportee: async () => {
        let repares = 0
        const now = new Date().toISOString()
        const { normaliserScoreSgs } = await import('../utils')
        // Dernière signature SGS par aérodrome (jamais d'écrasement par une vieille).
        const dernieres = new Map<string, Surveillance>()
        for (const s of get().surveillances) {
          if (!s.sgs_evaluation_signee_le) continue
          const precedent = dernieres.get(s.aerodrome_id)
          if (!precedent || (precedent.sgs_evaluation_signee_le || '') < (s.sgs_evaluation_signee_le || '')) {
            dernieres.set(s.aerodrome_id, s)
          }
        }
        for (const s of dernieres.values()) {
          const prepa = s.sgs_evaluation_prepa as EvaluationSGS | null | undefined
          if (!prepa || typeof prepa.scoreGlobal !== 'number') continue
          const aero = (get().aerodromes || []).find(a => a.id === s.aerodrome_id)
          if (!aero) continue
          const maturite = construireMaturiteContinue(
            (aero.maturite_sgs_detaille as never) || null,
            prepa,
            {
              date: prepa.date || s.sgs_evaluation_signee_le || now,
              evaluePar: prepa.inspecteurNom || '',
              surveillanceId: s.id,
              source: codeSgsPourMission(s.type),
            },
          )
          // Comparaison sur le score lissé (idempotent même après lissage).
          const attendu = normaliserScoreSgs(maturite.scoreGlobal, 50)
          const actuel = normaliserScoreSgs(aero.maturite_sgs, 50)
          if (attendu === actuel) continue
          await get().updateAerodrome(aero.id, {
            maturite_sgs: maturite.scoreGlobal,
            maturite_sgs_detaille: maturite as never,
          })
          repares++
        }
        return repares
      },

      getProchaineEtape: (surveillance) => {
        const mapping: Record<Surveillance['statut'], { type: 'checklist' | 'ecarts' | 'rapport' | 'lettre' | 'transmission' | null; label: string }> = {
          'planifiee': { type: 'checklist', label: 'Démarrer la checklist' },
          'en_cours': { type: 'checklist', label: 'Continuer la checklist' },
          'checklist_signee': { type: 'ecarts', label: 'Rédiger les écarts' },
          'ecarts_signes': { type: 'rapport', label: 'Rédiger le rapport' },
          'rapport_signe': { type: 'lettre', label: 'Rédiger la lettre' },
          'lettre_signee': { type: 'transmission', label: 'Transmettre' },
          'transmise': { type: null, label: 'Terminée' },
          'archivee': { type: null, label: 'Archivée' }
        }
        return mapping[surveillance.statut]
      },
      
      peutPasserEtape: (surveillanceId) => {
        const surveillance = get().surveillances.find(s => s.id === surveillanceId)
        if (!surveillance) return { peut: false, raison: 'Surveillance introuvable' }
        const items = get().checklistItems?.[surveillanceId] || []
        const ecarts = get().ecartsRedaction.filter(e => e.surveillance_id === surveillanceId)
        const itemsNSNV = get().getItemsNSNV(surveillanceId)
        switch (surveillance.statut) {
          case 'planifiee': return { peut: true }
          case 'en_cours': {
            // Portée SGS seule : pas d'items de checklist standard — la
            // signature de l'évaluation SGS (PAOE) fait foi.
            const portee = surveillance.portee || []
            const isSgsOnly = portee.length === 1 && portee[0] === 'SGS'
            if (isSgsOnly) {
              return surveillance.sgs_evaluation_signee_le
                ? { peut: true }
                : { peut: false, raison: "L'évaluation SGS doit être renseignée et signée" }
            }
            const progression = get().calculerProgression(surveillanceId)
            if (progression < 100) {
              return { peut: false, raison: `${100 - progression}% des items non renseignés` }
            }
            // Chaque décision NS doit être justifiée (observation ou stylet) :
            // sans constat écrit, pas d'écart traçable derrière.
            const surv = get().surveillances.find(s => s.id === surveillanceId)
            const hierarchie = (surv?.checklist_hierarchy || []) as Array<{
              items?: Array<{ resultat?: string; observation?: string; observation_stylus_data?: string }>
              sousDomaines?: Array<{
                items?: Array<{ resultat?: string; observation?: string; observation_stylus_data?: string }>
                sousSousDomaines?: Array<{ items?: Array<{ resultat?: string; observation?: string; observation_stylus_data?: string }> }>
              }>
            }>
            let nsSansObs = 0
            let nvSansMotif = 0
            const compter = (items?: Array<{ resultat?: string; observation?: string; observation_stylus_data?: string }>) => {
              for (const i of items || []) {
                const sansMotif = !(i.observation || '').trim() && !(i.observation_stylus_data || '').trim()
                if ((i.resultat || '').toUpperCase() === 'NS' && sansMotif) nsSansObs++
                // NV sans motif : on ne signe pas sans savoir pourquoi ce n'est pas vérifié.
                if ((i.resultat || '').toUpperCase() === 'NV' && sansMotif) nvSansMotif++
              }
            }
            if (hierarchie.length > 0) {
              for (const d of hierarchie) {
                compter(d.items)
                for (const sd of d.sousDomaines || []) {
                  compter(sd.items)
                  for (const ssd of sd.sousSousDomaines || []) compter(ssd.items)
                }
              }
            } else {
              compter((get().checklistItems?.[surveillanceId] || []) as Array<{ resultat?: string; observation?: string; observation_stylus_data?: string }>)
            }
            if (nsSansObs > 0) {
              return { peut: false, raison: `${nsSansObs} item(s) NS sans observation — justifiez chaque non-conformité avant de signer` }
            }
            if (nvSansMotif > 0) {
              return { peut: false, raison: `${nvSansMotif} item(s) NV sans motif — dites pourquoi chaque item n'est pas vérifié avant de signer` }
            }
            // Toutes les checklists réellement utilisées (standard, suivi,
            // PAC) doivent être signées avant de quitter l'étape checklist.
            const stCheck = get()
            const ctxCheck: ContexteSignaturesChecklist = {
              utilisateurs: stCheck.utilisateurs || [],
              inspecteurs: stCheck.inspecteurs || [],
              ecarts: stCheck.ecarts || [],
              delegations: stCheck.delegations || [],
            }
            const manquante = checklistsUtilisees(surveillance, ctxCheck.ecarts)
              .find(k => !estChecklistSignee(surveillance, k, ctxCheck))
            if (manquante) {
              return {
                peut: false,
                raison: `La checklist « ${LIBELLES_CHECKLISTS_SIGNATURE[manquante]} » doit être signée avant de continuer`,
              }
            }
            return { peut: true }
          }
          case 'checklist_signee': {
            if (itemsNSNV.length > 0 && ecarts.length === 0) {
              return { peut: false, raison: 'Des items NS/NV nécessitent la rédaction d\'écarts' }
            }
            return { peut: true }
          }
          case 'ecarts_signes': {
            // Le rapport ne peut passer à « signé » qu'avec la signature de
            // tous les inspecteurs qualifiés de l'équipe (chef compris) et des
            // experts externes éventuels du dossier de certification.
            const signatures = surveillance.signatures_rapport || []
            const stRapport = get()
            const requis = signatairesRequisRapportEtendus({
              surveillance,
              inspecteurs: stRapport.inspecteurs || [],
              utilisateurs: stRapport.utilisateurs || [],
              certifications: stRapport.certifications || [],
            }).tous
            const signataires = new Set(signatures.map(s => s.signataire_id))
            const manquants = requis.filter(id => !signataires.has(id))
            if (manquants.length > 0) {
              return { peut: false, raison: `Signature du rapport : ${manquants.length} signataire(s) qualifié(s) manquant(s) — titulaires/principaux et experts externes` }
            }
            return { peut: true }
          }
          case 'rapport_signe': {
            // R3 — le rapport est signé par tous les titulaires et principaux
            // de l'équipe (chef compris), observateurs exclus, ainsi que par
            // les experts externes du dossier de certification.
            const signatures = surveillance.signatures_rapport || []
            const stRapport = get()
            const requis = signatairesRequisRapportEtendus({
              surveillance,
              inspecteurs: stRapport.inspecteurs || [],
              utilisateurs: stRapport.utilisateurs || [],
              certifications: stRapport.certifications || [],
            }).tous
            const signataires = new Set(signatures.map(s => s.signataire_id))
            const manquants = requis.filter(id => !signataires.has(id))
            if (manquants.length > 0) {
              return { peut: false, raison: `Signature du rapport : ${manquants.length} signataire(s) qualifié(s) manquant(s) — titulaires/principaux et experts externes` }
            }
            return { peut: true }
          }
          case 'lettre_signee': return { peut: surveillance.lettre_signee_url ? true : false }
          case 'transmise': {
            // Archivage possible quand tous les écarts sont clôturés
            const ecartsLies = get().ecarts.filter(e => e.surveillance_id === surveillanceId)
            if (ecartsLies.length > 0 && ecartsLies.some(e => e.statut !== 'cloture')) {
              return { peut: false, raison: 'Tous les écarts doivent être clôturés avant l\'archivage' }
            }
            return { peut: true }
          }
          default: return { peut: false }
        }
      },
      
      passerEtapeSuivante: async (surveillanceId) => {
        const { peut, raison } = get().peutPasserEtape(surveillanceId)
        if (!peut) {
          console.warn('[passerEtapeSuivante] Bloqué:', raison)
          const surveillance = get().surveillances.find(s => s.id === surveillanceId)
          if (surveillance) {
            storeEvents.emit('notification:envoyer', {
              user_id: get().user?.id || '',
              type: 'warning',
              title: 'Étape suivante indisponible',
              message: raison || 'Les conditions pour passer à l\'étape suivante ne sont pas réunies',
              canal: 'in_app',
            })
          }
          return { ok: false, raison }
        }
        const surveillance = get().surveillances.find(s => s.id === surveillanceId)
        if (!surveillance) return { ok: false, raison: 'Surveillance introuvable' }
        const mappingStatut: Record<Surveillance['statut'], Surveillance['statut']> = {
          'planifiee': 'en_cours',
          'en_cours': 'checklist_signee',
          'checklist_signee': 'ecarts_signes',
          'ecarts_signes': 'rapport_signe',
          'rapport_signe': 'lettre_signee',
          'lettre_signee': 'transmise',
          'transmise': 'archivee',
          'archivee': 'archivee'
        }
        const nouveauStatut = mappingStatut[surveillance.statut]
        // Statut terminal ou inconnu : rien à faire, la transition est un succès no-op
        if (!nouveauStatut || nouveauStatut === surveillance.statut) return { ok: true }
        {
          if (nouveauStatut !== 'transmise') {
            const updateData: Partial<Surveillance> = { statut: nouveauStatut }
            // Date réelle de fin = moment de l'archivage définitif (la
            // transmission a déjà posé sa propre date de fin).
            if (nouveauStatut === 'archivee') {
              updateData.date_fin = new Date().toISOString()
            }
            // Au moment de la signature checklist, persister la hiérarchie complète sur la surveillance
            // pour que l'exploitant puisse voir les résultats après rechargement
            if (nouveauStatut === 'checklist_signee') {
              const hierarchy = get().checklistHierarchy?.[surveillanceId]
              if (hierarchy && hierarchy.length > 0) {
                updateData.checklist_hierarchy = hierarchy
              }
            }
            await get().updateSurveillance(surveillanceId, updateData)
            // Rapport final signé : clôture des accès temporaires des experts
            // externes (codes d'accès + comptes techniques de mission).
            if (nouveauStatut === 'rapport_signe') {
              void import('@/lib/services/accesTemporaireExperts')
                .then(({ revoquerAccesExpertsPourSurveillance }) =>
                  revoquerAccesExpertsPourSurveillance({
                    surveillance: { id: surveillanceId, planning_id: surveillance.planning_id },
                    certifications: get().certifications || [],
                    updateCertification: get().updateCertification,
                  })
                )
                .catch((err: unknown) => console.warn('[passerEtapeSuivante] Clôture accès experts:', err))
            }
            // Sync Planning lors de l'archivage : le planning lié bascule à
            // `realisee` via événement (le slice plannings s'abonne).
            if (nouveauStatut === 'archivee') {
              const survLiee = get().surveillances.find(s => s.id === surveillanceId)
              storeEvents.emit('planning:mission-terminee', {
                planning_id: survLiee?.planning_id ?? '',
                surveillance_id: surveillanceId,
              })
            }
            // Feedback AERORISQ : ingérer les résultats de checklist pour recalibrage
            if (nouveauStatut === 'checklist_signee') {
              lancerFeedbackChecklist(surveillanceId)
              setTimeout(async () => {
                // Vérification de couverture documentaire
                try {
                  const { checklistVerificationEngine } = await import('@/lib/ia/agents/checklistVerificationEngine')
                  const report = await checklistVerificationEngine.verifier(surveillanceId)
                  if (report) {
                    const storeNow = get()
                    storeNow.updateSurveillance(surveillanceId, {
                      verification_report: {
                        dateVerification: report.dateVerification,
                        documents: report.documents.map(d => ({
                          docId: d.docId, docNom: d.docNom, aEvolue: d.aEvolue,
                          versionDoc: d.versionDoc, versionGeneree: d.versionGeneree,
                        })),
                        gapsCount: report.gaps.length,
                        scoreCouverture: report.scoreCouverture,
                        synthese: report.synthese,
                      },
                    })
                    if (report.scoreCouverture < 80 || report.documents.some(d => d.aEvolue)) {
                      console.warn(`[passerEtapeSuivante] Alerte couverture ${report.scoreCouverture}% — ${report.synthese}`)
                    }
                  }
                } catch (err) {
                  console.warn('[passerEtapeSuivante] Erreur vérification couverture:', err)
                }
              }, 0)
            }
            return { ok: true }
          }

          // Quand la surveillance est transmise, convertir les ecartsRedaction en ecarts officiels puis basculer à pac_attendu
            const now = new Date().toISOString()
            // Lire depuis le store Zustand en priorité
            let ecartsRedaction = get().ecartsRedaction.filter(e => e.surveillance_id === surveillanceId)
            // Fallback Supabase — si le store est vide (page rechargée entre la rédaction et la transmission)
            if (ecartsRedaction.length === 0) {
              console.log('[passerEtapeSuivante] ecartsRedaction vide en mémoire, chargement depuis Supabase...')
              ecartsRedaction = await datastore.fetchEcartsRedactionBySurveillance(surveillanceId)
              if (ecartsRedaction.length > 0) {
                // Remettre dans le store pour les prochains accès
                set((state: any) => ({
                  ecartsRedaction: [
                    ...state.ecartsRedaction.filter((e: any) => e.surveillance_id !== surveillanceId),
                    ...ecartsRedaction,
                  ],
                }))
              }
            }
            if (ecartsRedaction.length === 0) {
              ecartsRedaction = extractEcartsFromRapportHtml(surveillance) as EcartRedaction[]
              if (ecartsRedaction.length > 0) {
                console.log('[passerEtapeSuivante] Écarts reconstruits depuis le rapport signé')
              }
            }
            console.log(`[passerEtapeSuivante] ${ecartsRedaction.length} écarts(s) à convertir pour ${surveillanceId}`)
            
            // Convertir chaque ecartRedaction en ecart officiel
            // Références déjà prises (toutes surveillances confondues) :
            // l'index unique `ecarts(reference)` est global.
            const referencesUtilisees = new Set(get().ecarts.map((e: Ecart) => String(e.reference || '')))
            for (const ecartRedaction of ecartsRedaction) {
              const referenceVoulue = ecartRedaction.reference || `${new Date().getFullYear()}-REP-${String(get().ecarts.length + 1).padStart(2, '0')}`
              const referenceUnique = garantirReferenceEcartUnique(referenceVoulue, referencesUtilisees)
              const brouillon = referenceUnique !== ecartRedaction.reference
                ? { ...ecartRedaction, reference: referenceUnique }
                : ecartRedaction
              // Vérifier si l'écart existe déjà dans le tableau principal
              // (même id, ou même référence DANS cette surveillance uniquement :
              // une référence homonyme d'une autre surveillance ne doit pas
              // faire sauter la conversion).
              const ecartExistant = get().ecarts.find(
                e => e.id === brouillon.id || (e.surveillance_id === surveillanceId && e.reference === brouillon.reference),
              )
              
              if (!ecartExistant) {
                // Écart officiel via le constructeur pur
                // (lib/workflow/conversionEcarts) — la saga await la création.
                const newEcart = buildEcartOfficiel(brouillon, surveillance, now)

                await get().addEcart(newEcart)
                referencesUtilisees.add(newEcart.reference)
                if (referenceUnique !== ecartRedaction.reference) {
                  get().updateEcartRedaction(ecartRedaction.id, { reference: referenceUnique })
                  void datastore.updateEcartRedactionReference(ecartRedaction.id, referenceUnique)
                }

                // Notifier les operators
                const aerodrome = get().aerodromes.find(a => a.id === surveillance.aerodrome_id)
                const focalOperators = get().utilisateurs.filter(u => 
                  (u.role === 'focal_operator' || u.role === 'dg_operator' || u.role === 'staff_operator') && 
                  u.aerodrome_id === surveillance.aerodrome_id
                )
                
                focalOperators.forEach(operator => {
                  storeEvents.emit('notification:envoyer', {
                    user_id: operator.id,
                    type: 'warning',
                    title: 'Nouvel écart à traiter',
                    message: `Écart ${newEcart.reference} détecté lors de la surveillance ${surveillance.type}${aerodrome ? ` - ${aerodrome.code_oaci}` : ''}. Veuillez soumettre un PAC avant le ${new Date(newEcart.delai_pac).toLocaleDateString('fr-FR')}.`,
                    link: `/portail-exploitant/ecarts`,
                    canal: 'in_app'
                  })
                  
                  if (operator.notifications_email && (operator.notification_email || operator.email)) {
                    authFetch('/api/notifications/email', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        to: operator.notification_email || operator.email,
                        subject: `SGDA - Écart ${newEcart.reference} - PAC requis`,
                        template: 'ecart-pac-requis',
                        data: {
                          reference: newEcart.reference,
                          aerodrome: aerodrome?.nom || '',
                          libelle: newEcart.libelle,
                          niveau: newEcart.niveau_risque,
                          delai: new Date(newEcart.delai_pac).toLocaleDateString('fr-FR'),
                          lien: `/portail-exploitant/ecarts`
                        }
                      })
                    })
                    .catch(error => console.error('[Notification] Erreur:', error))
                  }
                })
              } else if (ecartExistant.statut === 'ouvert') {
                // L'écart existe déjà mais est encore ouvert → basculer à pac_attendu
                await get().updateEcart(ecartExistant.id, { statut: 'pac_attendu' })
              }
            }

            // Aussi gérer les écarts déjà dans le tableau principal (cas legacy)
            // (en parallèle pour ne pas sérialiser les écritures Supabase).
            const ecartsOuverts = get().ecarts.filter((e: Ecart) => 
              e.surveillance_id === surveillanceId && 
              e.statut === 'ouvert' &&
              !ecartsRedaction.some(er => er.id === e.id || er.reference === e.reference)
            )
            await Promise.all(ecartsOuverts.map((ecart: Ecart) =>
              get().updateEcart(ecart.id, { statut: 'pac_attendu' })
            ))

            // La date de fin réelle est posée dès la transmission au portail
            // exploitant (et rafraîchie à l'archivage).
            await get().updateSurveillance(surveillanceId, {
              statut: nouveauStatut,
              transmitted_at: now,
              date_fin: now,
            })

            // Sync Planning : la mission est terminée côté surveillance → le
            // planning lié bascule à `realisee` via événement (le slice
            // plannings s'abonne). Best-effort : ne bloque jamais la transmission.
            {
              const survLiee = get().surveillances.find(s => s.id === surveillanceId)
              storeEvents.emit('planning:mission-terminee', {
                planning_id: survLiee?.planning_id ?? '',
                surveillance_id: surveillanceId,
              })
            }

            // Publier le dossier PDF (checklist signée + rapport signé) vers le
            // portail exploitant EN ARRIÈRE-PLAN : la génération/upload PDF
            // (jsPDF + Storage) prenait plusieurs secondes et bloquait la
            // confirmation de transmission. On rend la main immédiatement, puis
            // on complète rapport_pdf_url / checklist_pdf_url dès que prêt.
            void (async () => {
              try {
                const { publierDossier } = await import('@/lib/services/dossierTransmission')
                const urls = await publierDossier(surveillanceId)
                const dossierUpdate: Partial<Surveillance> = {}
                if (urls.rapportPdfUrl) dossierUpdate.rapport_pdf_url = urls.rapportPdfUrl
                if (urls.checklistPdfUrl) dossierUpdate.checklist_pdf_url = urls.checklistPdfUrl
                if (Object.keys(dossierUpdate).length > 0) {
                  await get().updateSurveillance(surveillanceId, dossierUpdate)
                }
              } catch (err) {
                console.warn('[passerEtapeSuivante] Erreur publication dossier PDF:', err)
              }
            })()

            // Créer l'entrée dans le registre via événement (tranche registres propriétaire)
            const surv = get().surveillances.find(s => s.id === surveillanceId)
            if (surv) {
              const aero = get().aerodromes.find(a => a.id === surv.aerodrome_id)
              const entryData = registreUtils.toRegistreEntryFromSurveillance(surv, aero, get().registreEntries)
              storeEvents.emit('registre:ajouter', {
                id: crypto.randomUUID(),
                ...entryData,
                created_at: now,
              })
            }

            return { ok: true }
        }
      },

      verifierAvantTransmission: (surveillanceId) => {
        const surveillance = get().surveillances.find(s => s.id === surveillanceId)
        if (!surveillance) {
          return {
            ok: false,
            checklistSignee: false,
            ecartsTraites: false,
            rapportSigne: false,
            lettreSigneeDG: false,
            manquants: ['Surveillance introuvable']
          }
        }
        const items = get().checklistItems?.[surveillanceId] || []
        const itemsNSNV = get().getItemsNSNV(surveillanceId)
        const ecarts = get().ecartsRedaction.filter(e => e.surveillance_id === surveillanceId)
        // Toutes les checklists réellement utilisées (standard, suivi, PAC)
        // doivent être signées ; le SGS doit l'être aussi lorsqu'il est évalué.
        const stCheck = get()
        const ctxChecklist: ContexteSignaturesChecklist = {
          utilisateurs: stCheck.utilisateurs || [],
          inspecteurs: stCheck.inspecteurs || [],
          ecarts: stCheck.ecarts || [],
          delegations: stCheck.delegations || [],
        }
        const checklistsSignees = estToutesChecklistsSignees(surveillance, ctxChecklist)
        const sgsRequis =
          (surveillance.portee || []).includes('SGS') &&
          (!!surveillance.sgs_evaluation_prepa || !!surveillance.sgs_evaluation_signee_le)
        const checklistSignee = checklistsSignees && (!sgsRequis || !!surveillance.sgs_evaluation_signee_le)
        const ecartsTraites = itemsNSNV.length === ecarts.length
        // Cohérent avec la garde : tous les signataires qualifiés (R3) +
        // experts externes éventuels du dossier de certification.
        const requisRapport = signatairesRequisRapportEtendus({
          surveillance,
          inspecteurs: get().inspecteurs || [],
          utilisateurs: get().utilisateurs || [],
          certifications: get().certifications || [],
        }).tous
        const signatairesRapport = new Set((surveillance.signatures_rapport || []).map(s => s.signataire_id))
        const rapportSigne = requisRapport.length > 0 && requisRapport.every(id => signatairesRapport.has(id))
        const lettreSigneeDG = !!surveillance.lettre_signee_url
        const manquants: string[] = []
        if (!checklistSignee) manquants.push('Checklist non signée par toute l\'équipe')
        if (!ecartsTraites) manquants.push('Des écarts restent à traiter')
        if (!rapportSigne) manquants.push('Rapport non signé')
        if (!lettreSigneeDG) manquants.push('Lettre non signée par le DG')
        return {
          ok: checklistSignee && ecartsTraites && rapportSigne && lettreSigneeDG,
          checklistSignee,
          ecartsTraites,
          rapportSigne,
          lettreSigneeDG,
          manquants
        }
      },
})
