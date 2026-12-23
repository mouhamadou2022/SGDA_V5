// app/api/usoap/[...chemin]/route.ts
// API du module USOAP CMA / AGA (réservée aux rôles admin et inspector en
// écriture, lecture autorisée aux rôles USOAP). Toute écriture passe par les
// services serveur et leur audit ; aucune donnée officielle n'est écrite par IA.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  ROLES_USOAP_LECTURE,
  ROLES_USOAP_ECRITURE,
} from '@/lib/usoap/constantes'
import {
  acteurDepuisAuth,
  extraireFichierRequete,
  extraireFichiersRequete,
  lireCorps,
  parametresUrl,
  repondreErreur,
} from '@/lib/usoap/api'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'

import {
  listerEditions,
  obtenirEditionActive,
  listerPqEdition,
  importerReferentiel,
  activerEdition,
  comparerEditions,
  listerAnalysesImpact,
  deciderImpact,
  listerImportControle,
} from '@/lib/usoap/referentiel/service'
import {
  listerCycles,
  obtenirCycle,
  creerCycle,
  modifierCycle,
  cloturerCycle,
  listerMissions,
  creerMission,
  confirmerMission,
  realiserMission,
  listerResultatsOfficiels,
  enregistrerResultatOfficiel,
  validerResultatOfficiel,
  listerDeficiences,
  creerDeficience,
  mettreAJourDeficience,
  chronologieCycle,
} from '@/lib/usoap/cycles/service'
import {
  listerDocuments,
  obtenirDocument,
  creerDocument,
  ajouterVersionDocument,
  extraireDocument,
  rechercherChunks,
  urlSigneeDocument,
  marquerDocumentObsolete,
  BUCKET_USOAP,
} from '@/lib/usoap/documents/service'
import {
  listerRubriques,
  listerPreuves,
  creerPreuve,
  lierPreuveAqPq,
  retirerLienPreuve,
  validerPreuve,
  dossierPq,
} from '@/lib/usoap/preuves/service'
import { importerPreuvesAdmin } from '@/lib/usoap/preuves/import'
import {
  listerEvaluations,
  soumettreEvaluation,
  validerEvaluation,
  marquerEvaluationAReviser,
  historiqueEvaluation,
} from '@/lib/usoap/evaluations/service'
import {
  listerPac,
  chargerPac,
  listerStructures,
  creerPac,
  modifierPac,
  soumettrePac,
  decisionOaciPac,
  transitionnerEtapePac,
  ajouterPreuvePac,
  historiquePac,
  lierEcartPac,
  ajouterActionPac,
  mettreAJourActionPac,
} from '@/lib/usoap/pac/service'
import {
  chargerCockpitPac,
  chargerDetailEc,
  chargerSeriesEi,
  chargerSituationCycle,
} from '@/lib/usoap/cockpit/service'
import { calculerEtatEi, listerSnapshotsEi } from '@/lib/usoap/ei/service'
import { comparerMissions } from '@/lib/usoap/historique/comparateur'
import {
  listerAlertes,
  traiterAlerte,
  creerAlerteManuelle,
  evaluerAlertes,
  obtenirSeuilsAlertes,
  enregistrerSeuilsAlertes,
} from '@/lib/usoap/alertes/service'
import {
  listerPreparations,
  creerPreparation,
  tableauBordPreparation,
  simulerMission,
  listerSimulations,
} from '@/lib/usoap/preparations/service'
import {
  listerExports,
  creerEtGenererExport,
  telechargerExport,
} from '@/lib/usoap/exports/service'
import {
  repondreAssistant,
  rechercherSources,
  listerSuggestions,
  creerSuggestion,
  deciderSuggestion,
} from '@/lib/usoap/assistant/service'
import { listerJobs, creerJob, relancerJob, traiterFileJobs, TYPES_JOBS } from '@/lib/usoap/jobs/queue'
import {
  creerContribution,
  listerContributions,
  obtenirContribution,
  commenterContribution,
  deciderContribution,
  appliquerContribution,
  listerLecons,
} from '@/lib/usoap/contributions/service'
import { tableauBordSupervision, monTravailUsoap } from '@/lib/usoap/supervision/service'
import {
  exigerAdminUsoap,
  exigerProducteurUsoap,
  ETAPES_PAC_VALIDATION_ADMIN,
} from '@/lib/usoap/roles'

type ParamsRoute = { params: Promise<{ chemin: string[] }> }
type CtxRoute = { admin: SupabaseClient; acteur: ActeurUsoap }

const json = (data: unknown, statut = 200) => NextResponse.json(data as any, { status: statut })

function chaine(v: unknown): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s || null
}

function tableau(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(x => String(x)).filter(Boolean)
  return []
}

function depuisForme(v: unknown): boolean | null {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'boolean') return v
  return String(v) === 'true' || String(v) === '1'
}

async function contexte(request: Request, roles: readonly string[]): Promise<CtxRoute | NextResponse> {
  const auth = await requireAuth(request, roles)
  if (!auth.ok) return auth.response
  return { admin: auth.admin, acteur: acteurDepuisAuth(auth.ctx) }
}

async function corpsFichier(request: Request): Promise<{ body: Record<string, any>; file: { buffer: Uint8Array; nom: string; mime: string } | null }> {
  const ct = request.headers.get('content-type') || ''
  if (ct.includes('multipart/form-data')) {
    const f = await extraireFichierRequete(request)
    return { body: f.champs, file: { buffer: f.buffer, nom: f.nom, mime: f.mime } }
  }
  const body = await lireCorps(request)
  if (typeof body.base64 === 'string' && body.base64.length > 0) {
    const raw = body.base64.replace(/^data:[^;]+;base64,/, '')
    const buffer = new Uint8Array(Buffer.from(raw, 'base64'))
    if (buffer.length === 0) throw new ErreurUsoap('Fichier vide.', 400, 'FICHIER_VIDE')
    return {
      body,
      file: {
        buffer,
        nom: String(body.fichier_nom || body.nom || 'fichier'),
        mime: String(body.fichier_mime || body.mime || 'application/octet-stream'),
      },
    }
  }
  return { body, file: null }
}

export async function GET(request: Request, contexteRoute: ParamsRoute) {
  const ctx = await contexte(request, ROLES_USOAP_LECTURE)
  if (ctx instanceof NextResponse) return ctx
  const { admin, acteur } = ctx
  try {
    const chemin = (await contexteRoute.params).chemin || []
    const sp = parametresUrl(request)
    const q = (cle: string) => sp.get(cle)
    const [a, b, c, d] = chemin

    if (a === 'referentiel') {
      if (b === 'editions') return json({ items: await listerEditions(admin) })
      if (b === 'edition-active') return json({ edition: await obtenirEditionActive(admin) })
      if (b === 'pq') {
        return json(await listerPqEdition(admin, {
          editionId: q('edition_id') || q('editionId'),
          ec: q('ec'),
          ppq: depuisForme(q('ppq')),
          recherche: q('recherche') || q('q'),
        }))
      }
      if (b === 'impact') return json({ items: await listerAnalysesImpact(admin) })
      if (b === 'controle') return json({ items: await listerImportControle(admin) })
    }

    if (a === 'documents') {
      if (b === 'recherche') {
        return json({ items: await rechercherChunks(admin, { requete: q('q') || q('requete') || '', documentId: q('document_id'), limite: Number(q('limite') || 20) }) })
      }
      if (b && c === 'fichier') {
        return json(await urlSigneeDocument(admin, { documentId: b, versionId: q('version_id'), acteur }))
      }
      if (b) return json(await obtenirDocument(admin, b))
      return json({ items: await listerDocuments(admin, { recherche: q('recherche') || q('q'), statut: q('statut'), limite: q('limite') ? Number(q('limite')) : undefined }) })
    }

    if (a === 'preuves') {
      if (b === 'rubriques') return json({ items: await listerRubriques(admin) })
      if (b === 'dossier' && c) return json(await dossierPq(admin, c, { editionId: q('edition_id') }))
      return json({ items: await listerPreuves(admin, {
        pqId: q('pq_id'),
        documentId: q('document_id'),
        etat: q('etat') || q('etat_validation'),
        nature: q('nature'),
        limite: q('limite') ? Number(q('limite')) : undefined,
      }) })
    }

    if (a === 'evaluations') {
      if (b && c === 'historique') return json({ items: await historiqueEvaluation(admin, b) })
      const cycleId = q('cycle_id') || q('cycleId')
      if (!cycleId) throw new ErreurUsoap('cycle_id requis.', 400, 'CYCLE_REQUIS')
      const items = await listerEvaluations(admin, { cycleId, editionId: q('edition_id'), etat: q('etat') })
      return json({ items })
    }

    if (a === 'cycles') {
      if (!b) return json({ items: await listerCycles(admin) })
      if (c === 'chronologie') return json(await chronologieCycle(admin, b))
      if (c === 'missions') return json({ items: await listerMissions(admin, b) })
      if (c === 'situation') return json(await chargerSituationCycle(admin, b))
      return json(await obtenirCycle(admin, b))
    }

    if (a === 'missions') {
      if (b && c === 'resultats-officiels') return json({ items: await listerResultatsOfficiels(admin, { missionId: b }) })
    }
    if (a === 'resultats-officiels') {
      return json({ items: await listerResultatsOfficiels(admin, { missionId: q('mission_id'), cycleId: q('cycle_id'), pqId: q('pq_id'), actifs: q('actifs') !== 'false' }) })
    }
    if (a === 'deficiences') {
      return json({ items: await listerDeficiences(admin, { cycleId: q('cycle_id'), ec: q('ec'), statut: q('statut') }) })
    }
    if (a === 'comparaisons') {
      const cycleId = q('cycle_id')
      const missionAId = q('mission_a') || q('mission_a_id')
      const missionBId = q('mission_b') || q('mission_b_id')
      if (!missionAId || !missionBId) throw new ErreurUsoap('mission_a et mission_b requis.', 400, 'MISSIONS_REQUISES')
      return json(await comparerMissions(admin, { missionAId, missionBId, cycleId }))
    }

    if (a === 'pac') {
      if (!b) return json({ items: await listerPac(admin, { cycleId: q('cycle_id'), ec: q('ec'), statut: q('statut'), structureId: q('structure_id') }) })
      if (c === 'historique') return json(await historiquePac(admin, b))
      return json(await chargerPac(admin, b))
    }
    if (a === 'structures') return json({ items: await listerStructures(admin) })

    if (a === 'cockpit') {
      if (b === 'pac') return json(await chargerCockpitPac(admin, { cycleId: q('cycle_id') }))
      if ((b === 'ec') && c) return json(await chargerDetailEc(admin, { cycleId: q('cycle_id'), ec: c }))
      if (b === 'series-ei' || b === 'ei-series') {
        return json(await chargerSeriesEi(admin, { cycleId: q('cycle_id'), type: q('type'), portee: q('portee'), ec: q('ec') }))
      }
      if (b === 'situation') return json(await chargerSituationCycle(admin, q('cycle_id')))
    }

    if (a === 'ei') {
      if (b === 'snapshots') {
        const cycleId = q('cycle_id')
        if (!cycleId) throw new ErreurUsoap('cycle_id requis.', 400, 'CYCLE_REQUIS')
        return json({ items: await listerSnapshotsEi(admin, { cycleId, type: q('type'), portee: q('portee'), ec: q('ec'), limite: q('limite') ? Number(q('limite')) : undefined }) })
      }
      if (b === 'etat') {
        const cycleId = q('cycle_id')
        const editionId = q('edition_id')
        if (!cycleId || !editionId) throw new ErreurUsoap('cycle_id et edition_id requis.', 400, 'PARAMETRES_REQUIS')
        return json(await calculerEtatEi(admin, { cycleId, editionId }))
      }
    }

    if (a === 'alertes') {
      if (b === 'seuils') return json(await obtenirSeuilsAlertes(admin))
      if (b === 'actives') {
        const { data } = await admin.from('v_usoap_alertes_actives').select('*').limit(500)
        return json({ items: data ?? [] })
      }
      return json({ items: await listerAlertes(admin, {
        cycleId: q('cycle_id'),
        statut: q('statut'),
        strategiques: q('strategiques') === 'true',
        gravite: q('gravite'),
        ec: q('ec'),
      }) })
    }

    if (a === 'preparations') {
      if (!b) return json({ items: await listerPreparations(admin) })
      if (c === 'tableau-bord') return json(await tableauBordPreparation(admin, b, { enregistrer: q('enregistrer') !== 'false' }))
      if (c === 'simulations') return json({ items: await listerSimulations(admin, b) })
    }
    if (a === 'simulations') return json({ items: await listerSimulations(admin, q('preparation_id')) })

    if (a === 'exports') {
      if (b && c === 'telecharger') return json(await telechargerExport(admin, b, acteur))
      return json({ items: await listerExports(admin, q('limite') ? Number(q('limite')) : 50) })
    }

    if (a === 'assistant') {
      if (b === 'recherche') return json(await rechercherSources(admin, { q: q('q') || q('requete') || '', limite: q('limite') ? Number(q('limite')) : 8 }))
      if (b === 'suggestions') return json({ items: await listerSuggestions(admin, { statut: q('statut'), limite: q('limite') ? Number(q('limite')) : 50 }) })
    }

    if (a === 'jobs') {
      return json({ items: await listerJobs(admin, { statut: q('statut'), type: q('type'), limite: q('limite') ? Number(q('limite')) : 50 }) })
    }

    if (a === 'contributions') {
      exigerProducteurUsoap(acteur)
      if (b === 'lecons') {
        return json({ items: await listerLecons(admin, { cycleId: q('cycle_id'), limite: q('limite') ? Number(q('limite')) : 100 }) })
      }
      if (b) return json(await obtenirContribution(admin, b))
      return json({
        items: await listerContributions(admin, {
          cycleId: q('cycle_id'),
          statut: q('statut'),
          cibleType: q('cible_type'),
          typeDemande: q('type_demande'),
          priorite: q('priorite'),
          demandeurId: q('demandeur_id'),
          q: q('q') || q('recherche'),
          limite: q('limite') ? Number(q('limite')) : 100,
        }),
      })
    }

    if (a === 'supervision') {
      exigerAdminUsoap(acteur)
      if (b === 'tableau-bord' || !b) {
        return json(await tableauBordSupervision(admin, { cycleId: q('cycle_id'), acteur }))
      }
    }

    if (a === 'mon-travail') {
      exigerProducteurUsoap(acteur)
      return json(await monTravailUsoap(admin, { cycleId: q('cycle_id'), acteur }))
    }

    return json({ error: 'Route USOAP inconnue.', code: 'ROUTE_INCONNUE' }, 404)
  } catch (error) {
    return repondreErreur(error)
  }
}

export async function POST(request: Request, contexteRoute: ParamsRoute) {
  const ctx = await contexte(request, ROLES_USOAP_ECRITURE)
  if (ctx instanceof NextResponse) return ctx
  const { admin, acteur } = ctx
  try {
    const chemin = (await contexteRoute.params).chemin || []
    const [a, b, c, d, e] = chemin

    if (a === 'referentiel') {
      if (b === 'import') {
        const { body, file } = await corpsFichier(request)
        if (!file) throw new ErreurUsoap('Fichier DOCX du référentiel requis.', 400, 'FICHIER_MANQUANT')
        const resultat = await importerReferentiel(admin, {
          buffer: file.buffer,
          fichierNom: chaine(body.fichier_nom) || file.nom,
          editionId: chaine(body.edition_id),
          codeEdition: chaine(body.code_edition),
          revision: chaine(body.revision),
          libelle: chaine(body.libelle),
          dateEdition: chaine(body.date_edition),
          acteur,
        })
        return json(resultat, 201)
      }
      if (b === 'compare') {
        const body = await lireCorps(request)
        return json(await comparerEditions(admin, {
          sourceId: String(body.source_id || body.sourceId || ''),
          cibleId: String(body.cible_id || body.cibleId || ''),
          acteur,
          enregistrer: body.enregistrer !== false,
        }), 201)
      }
      if (b === 'activate' || b === 'activer') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        const editionId = String(body.edition_id || body.editionId || body.id || '')
        if (!editionId) throw new ErreurUsoap('edition_id requis.', 400, 'PARAMETRE_REQUIS')
        return json(await activerEdition(admin, editionId, acteur, chaine(body.motif)))
      }
      if (b === 'impact') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        if (body.ligne_id || body.ligneId) {
          return json(await deciderImpact(
            admin,
            String(body.ligne_id || body.ligneId),
            String(body.decision || 'a_revoir') as 'a_revoir' | 'maintenir' | 'reclasser' | 'invalider',
            chaine(body.commentaire),
            acteur,
          ))
        }
        throw new ErreurUsoap('ligne_id requis.', 400, 'PARAMETRE_REQUIS')
      }
    }

    if (a === 'documents') {
      if (b && c === 'versions') {
        const { body, file } = await corpsFichier(request)
        if (!file) throw new ErreurUsoap('Fichier requis.', 400, 'FICHIER_MANQUANT')
        const doc = await ajouterVersionDocument(admin, {
          documentId: b,
          buffer: file.buffer,
          fichierNom: chaine(body.fichier_nom) || file.nom,
          fichierMime: chaine(body.fichier_mime) || file.mime,
          dateDocument: chaine(body.date_document),
          motif: chaine(body.motif),
          acteur,
        })
        return json(doc, 201)
      }
      if (b && c === 'extraire') {
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await extraireDocument(admin, { documentId: b, versionId: chaine(body.version_id), acteur }))
      }
      if (b && c === 'obsolete') {
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await marquerDocumentObsolete(admin, b, acteur, chaine(body.motif)))
      }
      if (!b) {
        const { body, file } = await corpsFichier(request)
        const doc = await creerDocument(admin, {
          titre: String(body.titre || ''),
          typeDocument: chaine(body.type_document) || undefined,
          emetteur: chaine(body.emetteur),
          reference: chaine(body.reference),
          versionLibelle: chaine(body.version_libelle),
          dateDocument: chaine(body.date_document),
          langue: chaine(body.langue) || 'fr',
          description: chaine(body.description),
          origine: (chaine(body.origine) as any) || 'televerse',
          origineTable: chaine(body.origine_table),
          origineId: chaine(body.origine_id),
          urlSource: chaine(body.url_source),
          buffer: file?.buffer ?? null,
          fichierNom: file ? (chaine(body.fichier_nom) || file.nom) : null,
          fichierMime: file ? (chaine(body.fichier_mime) || file.mime) : null,
          acteur,
        })
        return json(doc, 201)
      }
    }

    if (a === 'preuves') {
      if (b === 'import') {
        exigerAdminUsoap(acteur)
        const { fichiers, champs } = await extraireFichiersRequete(request)
        let pqIds: string[] = []
        const brutPq = champs.pq_ids
        if (typeof brutPq === 'string') {
          try {
            const parsed = JSON.parse(brutPq)
            if (Array.isArray(parsed)) pqIds = parsed.map(String).filter(Boolean)
            else pqIds = brutPq.split(',').map(s => s.trim()).filter(Boolean)
          } catch {
            pqIds = brutPq.split(',').map(s => s.trim()).filter(Boolean)
          }
        } else if (Array.isArray(brutPq)) {
          pqIds = brutPq.map(String).filter(Boolean)
        }
        const bool = (v: unknown, defaut: boolean) => {
          if (v === undefined || v === null || v === '') return defaut
          if (typeof v === 'boolean') return v
          return !['false', '0', 'non', 'off'].includes(String(v).toLowerCase())
        }
        const resultat = await importerPreuvesAdmin(admin, {
          fichiers,
          cycleId: chaine(champs.cycle_id),
          pqIds,
          rubriqueId: chaine(champs.rubrique_id),
          rubriqueCode: chaine(champs.rubrique_code),
          nature: chaine(champs.nature) || 'documentaire',
          pertinence: chaine(champs.pertinence) || 'directe',
          datePreuve: chaine(champs.date_preuve),
          commentaire: chaine(champs.commentaire),
          titre: chaine(champs.titre),
          valider: bool(champs.valider, true),
          analyser: bool(champs.analyser, true),
          acteur,
        })
        return json(resultat, 201)
      }
      if (b && c === 'valider') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        return json(await validerPreuve(admin, {
          preuveId: b,
          decision: String(body.decision || 'validee') as any,
          motif: chaine(body.motif) || chaine(body.commentaire),
          acteur,
        }))
      }
      if (b && c === 'lier') {
        const body = await lireCorps(request)
        return json(await lierPreuveAqPq(admin, {
          pqId: String(body.pq_id || body.pqId || ''),
          preuveId: b,
          rubriqueId: String(body.rubrique_id || body.rubriqueId || ''),
          role: (chaine(body.role) as any) || 'preuve_principale',
          commentaire: chaine(body.commentaire),
          acteur,
        }), 201)
      }
      if (b === 'liens' && c === 'retirer') {
        const body = await lireCorps(request)
        return json(await retirerLienPreuve(admin, String(body.lien_id || d || ''), acteur))
      }
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerPreuve(admin, {
          documentId: chaine(body.document_id),
          versionId: chaine(body.version_id),
          extractionId: chaine(body.extraction_id),
          chunkPk: chaine(body.chunk_pk),
          localisationTexte: chaine(body.localisation_texte),
          localisationJsonb: body.localisation_jsonb || {},
          extraitTexte: chaine(body.extrait_texte),
          datePreuve: chaine(body.date_preuve),
          nature: chaine(body.nature) || 'documentaire',
          pertinence: chaine(body.pertinence) || 'directe',
          sourceCreation: (chaine(body.source_creation) as any) || 'humain',
          pqId: chaine(body.pq_id),
          rubriqueId: chaine(body.rubrique_id),
          rubriqueCode: chaine(body.rubrique_code),
          role: (chaine(body.role) as any) || 'preuve_principale',
          commentaire: chaine(body.commentaire),
          acteur,
        }), 201)
      }
    }

    if (a === 'evaluations') {
      if (b === 'soumettre') {
        const body = await lireCorps(request)
        return json(await soumettreEvaluation(admin, {
          cycleId: String(body.cycle_id || body.cycleId || ''),
          pqId: String(body.pq_id || body.pqId || ''),
          statutInterne: String(body.statut_interne || body.statutInterne || ''),
          justification: chaine(body.justification),
          synthese: chaine(body.synthese),
          acteur,
        }), 201)
      }
      if (b && c === 'valider') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await validerEvaluation(admin, b, acteur, { commentaire: chaine(body.commentaire) }))
      }
      if (b && c === 'reviser') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        return json(await marquerEvaluationAReviser(admin, { evaluationId: b, motif: String(body.motif || ''), acteur }))
      }
    }

    if (a === 'cycles') {
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerCycle(admin, {
          code: String(body.code || ''),
          libelle: String(body.libelle || ''),
          editionId: chaine(body.edition_id),
          dateOuverture: chaine(body.date_ouverture),
          acteur,
        }), 201)
      }
      if (c === 'cloturer') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await cloturerCycle(admin, b, acteur, chaine(body.motif)))
      }
      if (c === 'missions') {
        const body = await lireCorps(request)
        return json(await creerMission(admin, {
          cycleId: b,
          typeMission: String(body.type_mission || 'icvm') as 'full_scope' | 'icvm',
          titre: String(body.titre || ''),
          codeOaci: chaine(body.code_oaci),
          dateDebut: chaine(body.date_debut),
          dateFin: chaine(body.date_fin),
          dateConfirmationOaci: chaine(body.date_confirmation_oaci),
          referenceOaci: chaine(body.reference_oaci),
          perimetreType: (chaine(body.perimetre_type) as any) || 'complet',
          perimetre: body.perimetre || {},
          pqIds: tableau(body.pq_ids),
          observations: chaine(body.observations),
          statut: (chaine(body.statut) as any) || 'confirmee_oaci',
          acteur,
        }), 201)
      }
    }

    if (a === 'missions') {
      if (b && c === 'confirmer') {
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await confirmerMission(admin, b, {
          dateConfirmation: chaine(body.date_confirmation) || chaine(body.date_confirmation_oaci),
          dateDebut: chaine(body.date_debut),
          referenceOaci: chaine(body.reference_oaci),
          acteur,
        }))
      }
      if (b && c === 'realiser') {
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await realiserMission(admin, b, {
          dateFin: chaine(body.date_fin),
          referenceOaci: chaine(body.reference_oaci),
          observations: chaine(body.observations),
          acteur,
        }))
      }
      if (b && c === 'resultats-officiels') {
        const body = await lireCorps(request)
        return json(await enregistrerResultatOfficiel(admin, {
          missionId: chaine(body.mission_id) || b,
          pqId: String(body.pq_id || ''),
          statutOfficiel: String(body.statut_officiel || '') as any,
          dateResultat: chaine(body.date_resultat),
          referenceOaci: chaine(body.reference_oaci),
          sourceDocumentId: chaine(body.source_document_id),
          observation: chaine(body.observation),
          acteur,
        }), 201)
      }
    }

    if (a === 'resultats-officiels' && b) {
      if (c === 'valider') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await validerResultatOfficiel(admin, b, acteur, {
          referenceOaci: chaine(body.reference_oaci),
          dateResultat: chaine(body.date_resultat),
        }))
      }
    }

    if (a === 'deficiences') {
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerDeficience(admin, {
          cycleId: String(body.cycle_id || ''),
          missionOrigineId: chaine(body.mission_origine_id),
          pqId: String(body.pq_id || ''),
          libelle: String(body.libelle || ''),
          description: chaine(body.description),
          codeOfficiel: chaine(body.code_officiel),
          referenceOaci: chaine(body.reference_oaci),
          sourceDocumentId: chaine(body.source_document_id),
          dateIdentification: chaine(body.date_identification),
          acteur,
        }), 201)
      }
    }

    if (a === 'pac') {
      if (b && c === 'actions') {
        const body = await lireCorps(request)
        return json(await ajouterActionPac(admin, {
          pacId: b,
          libelle: String(body.libelle || ''),
          description: chaine(body.description),
          structureId: chaine(body.structure_id),
          dateDebutPrevue: chaine(body.date_debut_prevue),
          dateFinPrevue: chaine(body.date_fin_prevue),
          dateFinReelle: chaine(body.date_fin_reelle),
          statut: chaine(body.statut) || 'planifiee',
          acteur,
        }), 201)
      }
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerPac(admin, {
          cycleId: String(body.cycle_id || ''),
          reference: chaine(body.reference),
          titre: String(body.titre || ''),
          description: chaine(body.description),
          origine: chaine(body.origine) || 'audit_interne',
          ecPrincipal: chaine(body.ec_principal),
          echeanceCible: chaine(body.echeance_cible),
          responsableId: chaine(body.responsable_id),
          responsableStructureId: chaine(body.responsable_structure_id),
          pqIds: tableau(body.pq_ids),
          deficienceIds: tableau(body.deficience_ids),
          structures: Array.isArray(body.structures) ? body.structures : [],
          acteur,
        }), 201)
      }
      if (c === 'soumettre') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await soumettrePac(admin, b, {
          dateSoumission: chaine(body.date_soumission),
          documentSoumissionId: chaine(body.document_soumission_id),
          referenceOaci: chaine(body.reference_oaci),
          acteur,
        }))
      }
      if (c === 'decision-oaci') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        return json(await decisionOaciPac(admin, b, {
          decision: String(body.decision || '') as any,
          dateEvaluation: chaine(body.date_evaluation),
          referenceOaci: chaine(body.reference_oaci),
          commentaire: chaine(body.commentaire),
          acteur,
        }))
      }
      if (c === 'etapes' && d) {
        if ((ETAPES_PAC_VALIDATION_ADMIN as readonly string[]).includes(d)) {
          exigerAdminUsoap(acteur)
        }
        const body = await lireCorps(request)
        return json(await transitionnerEtapePac(admin, {
          pacId: b,
          etape: d,
          statut: String(body.statut || 'atteinte') as any,
          commentaire: chaine(body.commentaire),
          dateAtteinte: chaine(body.date_atteinte),
          datePrevue: chaine(body.date_prevue),
          referenceOaci: chaine(body.reference_oaci),
          niveauValidation: (chaine(body.niveau_validation) as any) || 'interne',
          preuveIds: tableau(body.preuve_ids),
          acteur,
        }))
      }
      if (c === 'preuves') {
        const body = await lireCorps(request)
        return json(await ajouterPreuvePac(admin, {
          pacId: b,
          etape: chaine(body.etape),
          preuveId: String(body.preuve_id || ''),
          role: (chaine(body.role) as any) || 'preuve_principale',
          commentaire: chaine(body.commentaire),
          acteur,
        }), 201)
      }
      if (c === 'lier-ecart') {
        const body = await lireCorps(request)
        return json(await lierEcartPac(admin, {
          pacId: b,
          ecartId: String(body.ecart_id || ''),
          commentaire: chaine(body.commentaire),
          acteur,
        }), 201)
      }
    }

    if (a === 'alertes') {
      if (b === 'seuils') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        return json(await enregistrerSeuilsAlertes(admin, body, acteur))
      }
      if (b === 'evaluer') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await evaluerAlertes(admin, { cycleId: chaine(body.cycle_id), acteur }))
      }
      if (b && c === 'traiter') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        return json(await traiterAlerte(admin, b, {
          statut: String(body.statut || 'en_revue') as any,
          decision: chaine(body.decision),
          commentaire: chaine(body.commentaire),
          acteur,
        }))
      }
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerAlerteManuelle(admin, {
          cycleId: String(body.cycle_id || ''),
          typeAlerte: chaine(body.type_alerte) || 'manuelle',
          gravite: chaine(body.gravite) || 'moyenne',
          niveauStrategique: depuisForme(body.niveau_strategique) ?? true,
          titre: String(body.titre || ''),
          detail: chaine(body.detail),
          ecCode: chaine(body.ec_code),
          pqId: chaine(body.pq_id),
          acteur,
        }), 201)
      }
    }

    if (a === 'preparations') {
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerPreparation(admin, {
          titre: String(body.titre || ''),
          typePreparation: (chaine(body.type_preparation) as any) || 'full_scope_blanc',
          editionId: chaine(body.edition_id),
          cycleCibleId: chaine(body.cycle_cible_id),
          dateCible: chaine(body.date_cible),
          objectifs: chaine(body.objectifs),
          pqIds: tableau(body.pq_ids),
          perimetre: body.perimetre || {},
          acteur,
        }), 201)
      }
      if (c === 'simuler') {
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await simulerMission(admin, {
          preparationId: b,
          modele: chaine(body.modele),
          sourcesSupplementaires: Array.isArray(body.sources_supplementaires) ? body.sources_supplementaires : [],
          acteur,
        }), 201)
      }
    }

    if (a === 'exports') {
      const body = await lireCorps(request)
      return json(await creerEtGenererExport(admin, {
        typeExport: String(body.type_export || body.typeExport || '') as any,
        format: String(body.format || '') as any,
        mode: (chaine(body.mode) as any) || 'travail',
        perimetre: body.perimetre || {},
        acteur,
      }), 201)
    }

    if (a === 'assistant') {
      if (!b) {
        const body = await lireCorps(request)
        return json(await repondreAssistant(admin, {
          question: String(body.question || ''),
          acteur,
          cycleId: chaine(body.cycle_id),
        }))
      }
      if (b === 'suggestions' && c && d === 'decider') {
        exigerAdminUsoap(acteur)
        const body = await lireCorps(request)
        return json(await deciderSuggestion(admin, c, {
          decision: String(body.decision || '') as any,
          commentaire: chaine(body.commentaire),
          acteur,
        }))
      }
      if (b === 'suggestions') {
        const body = await lireCorps(request)
        return json(await creerSuggestion(admin, {
          cibleType: (chaine(body.cible_type) as any) || 'preuve',
          cibleId: chaine(body.cible_id),
          typeSuggestion: chaine(body.type_suggestion) || 'suggestion',
          contenu: body.contenu || {},
          sources: Array.isArray(body.sources) ? body.sources : [],
          acteur,
          tache: chaine(body.tache) || undefined,
        }), 201)
      }
    }

    if (a === 'contributions') {
      if (b && c === 'decider') {
        const body = await lireCorps(request)
        return json(await deciderContribution(admin, b, {
          decision: String(body.decision || 'acceptee') as any,
          motif: chaine(body.motif),
          leconApprise: chaine(body.lecon_apprise),
          acteur,
        }))
      }
      if (b && c === 'appliquer') {
        const body = await lireCorps(request)
        return json(await appliquerContribution(admin, b, {
          noteApplication: chaine(body.note_application),
          leconApprise: chaine(body.lecon_apprise),
          correctionAppliquee: chaine(body.correction_appliquee),
          regleAAssurer: chaine(body.regle_a_appliquer),
          acteur,
        }))
      }
      if (b && c === 'commenter') {
        const body = await lireCorps(request)
        return json(await commenterContribution(admin, {
          contributionId: b,
          message: String(body.message || ''),
          acteur,
        }))
      }
      if (!b) {
        const body = await lireCorps(request)
        return json(await creerContribution(admin, {
          cycleId: chaine(body.cycle_id),
          cibleType: String(body.cible_type || 'autre'),
          cibleId: chaine(body.cible_id),
          cibleLibelle: chaine(body.cible_libelle),
          typeDemande: String(body.type_demande || 'suggestion'),
          titre: String(body.titre || ''),
          motif: chaine(body.motif),
          proposition: body.proposition && typeof body.proposition === 'object' && !Array.isArray(body.proposition) ? body.proposition : {},
          priorite: chaine(body.priorite) || 'moyenne',
          echeance: chaine(body.echeance),
          acteur,
        }), 201)
      }
    }

    if (a === 'jobs') {
      exigerAdminUsoap(acteur)
      if (b && c === 'relancer') return json(await relancerJob(admin, b, acteur))
      if (b === 'traiter') {
        const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
        return json(await traiterFileJobs(admin, {
          type: chaine(body.type),
          limite: body.limite ? Number(body.limite) : 5,
        }))
      }
      if (!b) {
        const body = await lireCorps(request)
        const typeJob = String(body.type_job || '')
        if (!(TYPES_JOBS as readonly string[]).includes(typeJob)) {
          throw new ErreurUsoap('type_job invalide.', 400, 'TYPE_JOB_INVALIDE')
        }
        return json(await creerJob(admin, {
          typeJob: typeJob as any,
          payload: body.payload || {},
          dedupeKey: chaine(body.dedupe_key),
          priorite: body.priorite ? Number(body.priorite) : undefined,
          maxTentatives: body.max_tentatives ? Number(body.max_tentatives) : undefined,
          creePar: acteur.userId,
        }), 201)
      }
    }

    void e
    void BUCKET_USOAP
    return json({ error: 'Route USOAP inconnue.', code: 'ROUTE_INCONNUE' }, 404)
  } catch (error) {
    return repondreErreur(error)
  }
}

export async function PATCH(request: Request, contexteRoute: ParamsRoute) {
  const ctx = await contexte(request, ROLES_USOAP_ECRITURE)
  if (ctx instanceof NextResponse) return ctx
  const { admin, acteur } = ctx
  try {
    const chemin = (await contexteRoute.params).chemin || []
    const [a, b, c, d] = chemin
    const body = await lireCorps(request)

    if (a === 'cycles' && b) {
      return json(await modifierCycle(admin, b, {
        libelle: body.libelle !== undefined ? String(body.libelle) : undefined,
        code: body.code !== undefined ? String(body.code) : undefined,
        dateOuverture: body.date_ouverture !== undefined ? chaine(body.date_ouverture) : undefined,
        editionId: body.edition_id !== undefined ? chaine(body.edition_id) : undefined,
      }, acteur))
    }
    if (a === 'deficiences' && b) {
      if (body.statut_officiel !== undefined) exigerAdminUsoap(acteur)
      return json(await mettreAJourDeficience(admin, b, {
        libelle: body.libelle !== undefined ? String(body.libelle) : undefined,
        description: body.description !== undefined ? chaine(body.description) : undefined,
        codeOfficiel: body.code_officiel !== undefined ? chaine(body.code_officiel) : undefined,
        referenceOaci: body.reference_oaci !== undefined ? chaine(body.reference_oaci) : undefined,
        statutOfficiel: body.statut_officiel as any,
        acteur,
      }))
    }
    if (a === 'pac' && b && c === 'actions' && d) {
      return json(await mettreAJourActionPac(admin, {
        pacId: b,
        actionId: d,
        patch: {
          libelle: body.libelle !== undefined ? String(body.libelle) : undefined,
          description: body.description !== undefined ? chaine(body.description) : undefined,
          structureId: body.structure_id !== undefined ? chaine(body.structure_id) : undefined,
          dateDebutPrevue: body.date_debut_prevue !== undefined ? chaine(body.date_debut_prevue) : undefined,
          dateFinPrevue: body.date_fin_prevue !== undefined ? chaine(body.date_fin_prevue) : undefined,
          dateFinReelle: body.date_fin_reelle !== undefined ? chaine(body.date_fin_reelle) : undefined,
          statut: body.statut !== undefined ? String(body.statut) : undefined,
        },
        acteur,
      }))
    }
    if ((a === 'pac') && b) {
      return json(await modifierPac(admin, b, {
        titre: body.titre !== undefined ? String(body.titre) : undefined,
        description: body.description !== undefined ? chaine(body.description) : undefined,
        echeanceCible: body.echeance_cible !== undefined ? chaine(body.echeance_cible) : undefined,
        responsableId: body.responsable_id !== undefined ? chaine(body.responsable_id) : undefined,
        responsableStructureId: body.responsable_structure_id !== undefined ? chaine(body.responsable_structure_id) : undefined,
        statutMiseEnOeuvreAnnule: depuisForme(body.statut_mise_en_oeuvre_annule) ?? undefined,
        acteur,
      }))
    }
    if (a === 'alertes' && b === 'seuils') {
      exigerAdminUsoap(acteur)
      return json(await enregistrerSeuilsAlertes(admin, body, acteur))
    }
    return json({ error: 'Route USOAP inconnue.', code: 'ROUTE_INCONNUE' }, 404)
  } catch (error) {
    return repondreErreur(error)
  }
}

export async function DELETE(request: Request, contexteRoute: ParamsRoute) {
  const ctx = await contexte(request, ROLES_USOAP_ECRITURE)
  if (ctx instanceof NextResponse) return ctx
  const { admin, acteur } = ctx
  try {
    const chemin = (await contexteRoute.params).chemin || []
    const [a, b, c] = chemin
    const body = await lireCorps(request).catch(() => ({} as Record<string, any>))
    if (a === 'preuves' && b === 'liens' && c) {
      return json(await retirerLienPreuve(admin, c, acteur))
    }
    if (a === 'preuves' && b) {
      const lienId = chaine(body.lien_id)
      if (lienId) return json(await retirerLienPreuve(admin, lienId, acteur))
    }
    return json({ error: 'Route USOAP inconnue.', code: 'ROUTE_INCONNUE' }, 404)
  } catch (error) {
    return repondreErreur(error)
  }
}
