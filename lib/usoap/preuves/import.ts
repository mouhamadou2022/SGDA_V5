// lib/usoap/preuves/import.ts
// Import administrateur de preuves (PDF, DOCX, XLSX, TXT, images…) :
// stockage privé immuable, extraction déterministe, création et validation de
// preuves, liaison multi-PQ, analyse AERORISQ et proposition d'évaluation
// interne dans le cycle d'évaluation continue (validation humaine requise).

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { exigerAdminUsoap } from '@/lib/usoap/roles'
import { resoudreCycleSituation } from '@/lib/usoap/cockpit/service'
import { creerDocument, extraireDocument } from '@/lib/usoap/documents/service'
import { creerPreuve, lierPreuveAqPq, validerPreuve } from '@/lib/usoap/preuves/service'
import { analyserPreuveImportee } from '@/lib/usoap/analyse/service'
import { evaluerAlertes } from '@/lib/usoap/alertes/service'

export interface FichierPreuveImport {
  buffer: Uint8Array
  nom: string
  mime: string
}

function nomSansExtension(nom: string): string {
  return String(nom || 'preuve').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Preuve importée'
}

export async function importerPreuvesAdmin(
  client: SupabaseClient,
  params: {
    fichiers: FichierPreuveImport[]
    cycleId?: string | null
    pqIds: string[]
    rubriqueId?: string | null
    rubriqueCode?: string | null
    nature?: string
    pertinence?: string
    datePreuve?: string | null
    commentaire?: string | null
    titre?: string | null
    valider?: boolean
    analyser?: boolean
    acteur: ActeurUsoap
  },
) {
  exigerAdminUsoap(params.acteur)
  const fichiers = (params.fichiers || []).filter(f => f.buffer && f.buffer.length > 0)
  if (fichiers.length === 0) throw new ErreurUsoap('Sélectionnez au moins un fichier de preuve.', 400, 'FICHIER_MANQUANT')
  if (fichiers.length > 20) throw new ErreurUsoap('Maximum 20 fichiers par import.', 400, 'TROP_DE_FICHIERS')
  if (fichiers.some(f => f.buffer.length > 50 * 1024 * 1024)) {
    throw new ErreurUsoap('Un fichier dépasse la taille maximale de 50 Mo.', 413, 'FICHIER_TROP_GRAND')
  }
  const pqIds = Array.from(new Set((params.pqIds || []).filter(Boolean)))
  if (pqIds.length === 0) {
    throw new ErreurUsoap('Sélectionnez au moins une PQ cible pour rattacher les preuves et alimenter le cycle d’évaluation continue.', 400, 'PQ_REQUISE')
  }

  const cycle = await resoudreCycleSituation(client, params.cycleId)
  if (!cycle) throw new ErreurUsoap('Aucun cycle USOAP actif : créez un cycle avant d’importer des preuves.', 409, 'AUCUN_CYCLE')
  const editionId = String(cycle.edition_id)
  const { data: versions } = await client
    .from('usoap_pq_versions')
    .select('id, pq_id, numero_affiche, ec_code, question_texte, ppq')
    .eq('edition_id', editionId)
    .eq('statut_ligne', 'active')
    .in('pq_id', pqIds)
  const versionsParPq = new Map((versions ?? []).map((v: any) => [v.pq_id, v]))
  const horsEdition = pqIds.filter(id => !versionsParPq.has(id))
  if (horsEdition.length > 0) {
    throw new ErreurUsoap('Une ou plusieurs PQ sélectionnées n’appartiennent pas à l’édition du cycle.', 400, 'PQ_HORS_EDITION')
  }

  let rubriqueId = params.rubriqueId || null
  if (!rubriqueId && params.rubriqueCode) {
    const { data: r } = await client.from('usoap_rubriques').select('id').eq('code', params.rubriqueCode).maybeSingle()
    rubriqueId = r?.id || null
  }
  if (!rubriqueId) {
    const { data: r } = await client.from('usoap_rubriques').select('id').eq('code', 'R1').maybeSingle()
    rubriqueId = r?.id || null
  }
  if (!rubriqueId) throw new ErreurUsoap('Rubrique de preuve introuvable.', 404, 'RUBRIQUE_INTROUVABLE')

  const nature = params.nature || 'documentaire'
  const pertinence = params.pertinence || 'directe'
  const datePreuve = params.datePreuve || new Date().toISOString().slice(0, 10)
  const valider = params.valider !== false
  const analyser = params.analyser !== false
  const items: Array<Record<string, unknown>> = []
  const erreurs: string[] = []
  let importees = 0
  let validees = 0
  let analysees = 0
  const evaluationsProposees: Array<Record<string, unknown>> = []
  const suggestions: string[] = []

  for (const fichier of fichiers) {
    try {
      const baseNom = nomSansExtension(fichier.nom)
      const titre = params.titre?.trim() ? `${params.titre.trim()} — ${baseNom}` : baseNom
      const doc = await creerDocument(client, {
        titre,
        typeDocument: 'preuve_importee',
        emetteur: 'ANACIM',
        reference: fichier.nom,
        versionLibelle: 'Original importé',
        dateDocument: datePreuve,
        langue: 'fr',
        description: params.commentaire || null,
        origine: 'televerse',
        buffer: fichier.buffer,
        fichierNom: fichier.nom,
        fichierMime: fichier.mime || 'application/octet-stream',
        acteur: params.acteur,
      })
      importees += 1

      let extraction: any = null
      let erreurExtraction: string | null = null
      try {
        const r = await extraireDocument(client, {
          documentId: doc.document.id,
          versionId: doc.version?.id || null,
          acteur: params.acteur,
        })
        extraction = r
        if (r.statut !== 'terminee') erreurExtraction = r.erreur || 'Extraction indisponible'
      } catch (e) {
        erreurExtraction = (e as Error).message
      }

      const texteIntegral = extraction?.statut === 'terminee'
        ? String(extraction.extraction?.texte_integral || '')
        : ''
      const extraitPourPreuve = texteIntegral
        ? texteIntegral.slice(0, 1200)
        : (params.commentaire ? String(params.commentaire).slice(0, 1200) : `Preuve importée : ${fichier.nom}`)

      const preuveCreee = await creerPreuve(client, {
        documentId: doc.document.id,
        versionId: doc.version?.id || null,
        extractionId: extraction?.extraction?.id || null,
        localisationTexte: `Import admin — ${fichier.nom}${extraction?.statut === 'terminee' ? ` (${extraction.methode})` : ' (analyse métadonnées)'}`,
        extraitTexte: extraitPourPreuve,
        datePreuve,
        nature,
        pertinence,
        sourceCreation: 'humain',
        rubriqueId,
        role: 'preuve_principale',
        commentaire: params.commentaire || null,
        acteur: params.acteur,
      })

      for (const pqId of pqIds) {
        await lierPreuveAqPq(client, {
          pqId,
          preuveId: preuveCreee.id,
          rubriqueId,
          role: 'preuve_principale',
          commentaire: params.commentaire || null,
          acteur: params.acteur,
        })
      }

      let preuveFinale: any = preuveCreee
      if (valider) {
        preuveFinale = await validerPreuve(client, {
          preuveId: preuveCreee.id,
          decision: 'validee',
          motif: 'Import administrateur ANACIM — preuve originale analysée par AERORISQ',
          acteur: params.acteur,
        })
        validees += 1
      }

      let analyse: any = null
      if (analyser) {
        try {
          analyse = await analyserPreuveImportee(client, {
            preuveId: preuveCreee.id,
            documentId: doc.document.id,
            versionId: doc.version?.id || null,
            texteExtrait: texteIntegral || extraitPourPreuve,
            nomFichier: fichier.nom,
            commentaire: params.commentaire || null,
            cycleId: cycle.id,
            editionId,
            pqIds,
            acteur: params.acteur,
          })
          analysees += 1
          evaluationsProposees.push(...(analyse.evaluations_proposees || []))
          suggestions.push(...(analyse.suggestions || []))
        } catch (e) {
          erreurs.push(`Analyse impossible pour ${fichier.nom} : ${(e as Error).message}`)
        }
      }

      items.push({
        fichier: fichier.nom,
        document_id: doc.document.id,
        version_id: doc.version?.id || null,
        preuve_id: preuveCreee.id,
        statut_preuve: preuveFinale?.etat_validation || preuveCreee.etat_validation,
        extraction: extraction?.statut || 'non_tentee',
        methode_extraction: extraction?.methode || null,
        nb_chunks: extraction?.nb_chunks || 0,
        erreur_extraction: erreurExtraction,
        analyse: analyse?.analyses || [],
      })
    } catch (e) {
      erreurs.push(`${fichier.nom} : ${(e as Error).message}`)
      items.push({ fichier: fichier.nom, erreur: (e as Error).message })
    }
  }

  const resultat = {
    cycle_id: cycle.id,
    edition_id: editionId,
    fichiers_recus: fichiers.length,
    importees,
    validees,
    analysees,
    evaluations_proposees: evaluationsProposees,
    suggestions,
    erreurs,
    items,
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'import_preuves_admin',
    entiteType: 'preuve',
    entiteId: null,
    apres: {
      cycle_id: cycle.id,
      pq_ids: pqIds,
      nb_fichiers: fichiers.length,
      importees,
      validees,
      analysees,
      evaluations_proposees: evaluationsProposees.length,
      suggestions: suggestions.length,
      erreurs: erreurs.length,
      fichiers: fichiers.map(f => f.nom),
    },
  })
  await emettreEvenement(client, {
    cycleId: cycle.id,
    typeEvenement: 'preuves_importees',
    entiteType: 'preuve',
    entiteId: null,
    payload: { nb_fichiers: fichiers.length, importees, validees, analysees, evaluations_proposees: evaluationsProposees.length },
    acteur: params.acteur,
  })
  try {
    await evaluerAlertes(client, { cycleId: cycle.id, acteur: params.acteur })
  } catch (e) {
    console.error('[usoap/import-preuves] évaluation des alertes impossible', e)
  }
  return resultat
}
