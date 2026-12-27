// components/modules/evenements/EvenementRapport.tsx
'use client'

import { useState, useCallback } from 'react'
import { useAppStore } from '@/lib/store'
import { Download, Printer, FileText, X, Loader2 } from 'lucide-react'
import { downloadBlob } from '@/lib/pdfGenerator'
import {
  construireSectionAnalyseApprofondie,
  graphiqueBarres,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'
import { formatDateCourte } from '@/lib/utils'

interface EvenementRapportProps {
  evenementId: string
  onClose?: () => void
}

const FALLBACK = {
  id: 'evt-demo',
  reference: 'EVT-2024-001',
  type: 'Incident de piste',
  gravite: 'eleve',
  date: '2024-04-20',
  heure: '14:35',
  localisation: 'Piste 01/19 — Aérodrome GOBD (Dakar-Blaise Diagne)',
  description:
    'Sortie de piste d\'un aéronef léger lors d\'un atterrissage par vent traversier. Pas de blessés. Légères avaries sur l\'aéronef. L\'aéronef de type Cessna 172 immatriculé 6V-AFX effectuait une approche à vue sur la piste 01 lorsqu\'une rafale de vent traversier a entraîné la sortie de piste.',
  aerodrome_id: 'GOBD',
  aeronef: {
    immatriculation: '6V-AFX',
    type: 'Cessna 172',
    exploitant: 'Sénégal Air Formation',
  },
  services_alertes: ['Tour de contrôle GOBD', 'SSLIA GOBD', 'Gendarmerie nationale', 'ANACIM Direction'],
  actions_immediates:
    'Fermeture temporaire de la piste 01/19. Dépêche du véhicule SSLIA. Inspection de la piste effectuée. Rapport initial transmis à la direction.',
  inspecteur_id: 'ins-01',
  blesses: { mortels: 0, graves: 0, legers: 0, indemnes: 1 },
}

const GRAVITE_LABELS: Record<string, string> = {
  CRITIQUE: 'Critique', ORANGE: 'Élevé', JAUNE: 'Moyen', BLEU: 'Faible', GRIS: 'Faible',
}

function EvenementRapport({ evenementId, onClose }: EvenementRapportProps) {
  const [isExporting, setIsExporting] = useState(false)
  const evenements = useAppStore((s) => s.evenements)
  const ecarts = useAppStore((s) => s.ecarts)
  const utilisateurs = useAppStore((s) => s.utilisateurs)
  const aerodromes = useAppStore((s) => s.aerodromes)
  const evt = (evenements?.find((e) => e.id === evenementId) as typeof FALLBACK | undefined) ?? FALLBACK
  const aerodromeNom = aerodromes?.find(a => a.id === evt.aerodrome_id)?.nom || evt.aerodrome_id

  const ecartLie = ecarts?.find(e => e.evenement_id === evenementId)
  const inspecteur = evt.inspecteur_id ? utilisateurs?.find(u => u.id === evt.inspecteur_id) : null

  const construireRapportEvenement = useCallback((): RapportIANormalise => {
    const graviteLabel = GRAVITE_LABELS[evt.gravite] || evt.gravite
    const sections: RapportIANormalise['sections'] = [
      {
        titre: "Identification de l'événement",
        blocs: [
          { type: 'paragraphe', texte: `Ce rapport documente l'événement de sécurité ${evt.reference} survenu le ${evt.date} à ${evt.heure} sur l'aérodrome ${aerodromeNom}. Le tableau ci-dessous en précise le type, la gravité, la localisation et le statut de traitement.` },
          { type: 'tableau', entetes: ['Rubrique', 'Valeur'], lignes: [
            ["Type d'événement", evt.type || '—'], ['Niveau de gravité', graviteLabel], ['Aérodrome', aerodromeNom],
            ['Date et heure', `${evt.date} à ${evt.heure} UTC`], ['Localisation précise', evt.localisation || '—'], ['Référence rapport', evt.reference],
          ] },
        ],
      },
      { titre: 'Description des faits', blocs: [{ type: 'paragraphe', texte: evt.description || '—' }] },
    ]
    const parties: BlocRapportIA[] = []
    if (evt.aeronef) {
      parties.push({ type: 'sousTitre', texte: 'Aéronef impliqué' })
      parties.push({ type: 'tableau', entetes: ['Rubrique', 'Valeur'], lignes: [
        ['Immatriculation', evt.aeronef.immatriculation || '—'], ['Type', evt.aeronef.type || '—'], ['Exploitant', evt.aeronef.exploitant || '—'],
      ] })
    }
    if (evt.blesses) {
      parties.push({ type: 'sousTitre', texte: 'Bilan humain' })
      parties.push({ type: 'kpis', items: [
        { valeur: String(evt.blesses.mortels ?? 0), libelle: 'Décès', ton: 'danger' },
        { valeur: String(evt.blesses.graves ?? 0), libelle: 'Blessés graves', ton: 'warning' },
        { valeur: String(evt.blesses.legers ?? 0), libelle: 'Blessés légers', ton: 'warning' },
        { valeur: String(evt.blesses.indemnes ?? 0), libelle: 'Indemnes', ton: 'success' },
      ] })
      const totalPersonnes = (evt.blesses.mortels ?? 0) + (evt.blesses.graves ?? 0) + (evt.blesses.legers ?? 0) + (evt.blesses.indemnes ?? 0)
      const graphiqueBilan = graphiqueBarres(
        'Bilan humain de l’événement',
        [
          { libelle: 'Décès', valeur: evt.blesses.mortels ?? 0, affichage: String(evt.blesses.mortels ?? 0), ton: 'danger' as const },
          { libelle: 'Blessés graves', valeur: evt.blesses.graves ?? 0, affichage: String(evt.blesses.graves ?? 0), ton: 'warning' as const },
          { libelle: 'Blessés légers', valeur: evt.blesses.legers ?? 0, affichage: String(evt.blesses.legers ?? 0), ton: 'warning' as const },
          { libelle: 'Indemnes', valeur: evt.blesses.indemnes ?? 0, affichage: String(evt.blesses.indemnes ?? 0), ton: 'success' as const },
        ],
        { note: `Source : bilan humain de l’événement ${evt.reference} — ${totalPersonnes} personne(s) concernée(s).` },
      )
      if (graphiqueBilan) parties.push(graphiqueBilan)
    }
    if (evt.services_alertes?.length) {
      parties.push({ type: 'sousTitre', texte: 'Services alertés' })
      parties.push({ type: 'puces', items: evt.services_alertes })
    }
    if (parties.length > 0) {
      sections.push({
        titre: 'Parties impliquées',
        blocs: [{ type: 'paragraphe', texte: "Cette section identifie l'aéronef impliqué, le bilan humain et les services d'urgence alertés lors de l'événement." }, ...parties],
      })
    }
    sections.push({ titre: 'Actions immédiates', blocs: [{ type: 'paragraphe', texte: evt.actions_immediates || '—' }] })
    const analyseBlocs: BlocRapportIA[] = [{ type: 'paragraphe', texte: "L'analyse des causes et les actions correctives associées sont présentées ci-dessous, en lien avec l'écart éventuellement ouvert." }]
    if (ecartLie) {
      analyseBlocs.push({ type: 'sousTitre', texte: `Écart lié : ${ecartLie.reference}` })
      analyseBlocs.push({ type: 'paragraphe', texte: ecartLie.libelle || '—' })
      if (ecartLie.pac?.actions?.length) {
        analyseBlocs.push({ type: 'sousTitre', texte: 'Actions correctives' })
        analyseBlocs.push({ type: 'tableau', entetes: ['Action', 'Responsable'], lignes: ecartLie.pac.actions.map((a: any) => [a.description || '—', a.responsable || '—']) })
      }
    } else {
      analyseBlocs.push({ type: 'paragraphe', texte: "Analyse en cours — rapport d'investigation à joindre après clôture de l'enquête." })
    }
    sections.push({ titre: 'Analyse des causes', blocs: analyseBlocs })
    const graviteNormale = String(evt.gravite || '').toUpperCase()
    const blessesGravesOuMortels = (evt.blesses?.mortels ?? 0) + (evt.blesses?.graves ?? 0)
    const actionsCorrectives = ecartLie?.pac?.actions?.length || 0
    const sectionAnalyse = construireSectionAnalyseApprofondie({
      tendances: [
        `L’événement ${evt.reference} survenu le ${evt.date} à ${evt.heure} sur ${aerodromeNom} est de type « ${evt.type || '—'} » et de gravité « ${graviteLabel} ». ${ecartLie ? `Un écart est rattaché (${ecartLie.reference})${actionsCorrectives > 0 ? ` avec ${actionsCorrectives} action(s) corrective(s) déclarée(s)` : ' sans action corrective détaillée'}.` : 'Aucun écart n’est actuellement rattaché à cet événement.'}`,
        evt.blesses
          ? `Le bilan humain recense ${evt.blesses.mortels ?? 0} décès, ${evt.blesses.graves ?? 0} blessé(s) grave(s), ${evt.blesses.legers ?? 0} blessé(s) léger(s) et ${evt.blesses.indemnes ?? 0} personne(s) indemne(s).`
          : 'Aucun bilan humain chiffré n’est renseigné pour cet événement.',
      ],
      vigilances: [
        ...(['CRITIQUE', 'ORANGE'].includes(graviteNormale) ? [`Gravité ${graviteLabel} : l’analyse des causes profondes et la vérification de l’efficacité des mesures correctives sont prioritaires.`] : []),
        ...(blessesGravesOuMortels > 0 ? [`${blessesGravesOuMortels} personne(s) décédée(s) ou blessée(s) grave(s) : vérifier l’information des autorités et le suivi médical.`] : []),
        ...(!ecartLie ? ['Aucun écart n’est rattaché à l’événement : évaluer la nécessité d’en ouvrir un pour tracer les actions correctives.'] : []),
        ...(!evt.actions_immediates ? ['Actions immédiates non renseignées : compléter la fiche événement.'] : []),
        'Le rapport est établi à partir des données de l’événement disponibles au moment de la génération.',
      ],
      orientations: [
        ...(!ecartLie && ['CRITIQUE', 'ORANGE'].includes(graviteNormale) ? ['Ouvrir un écart et un PAC si l’enquête confirme un manquement de sécurité.'] : []),
        ...(ecartLie ? ['Suivre les actions correctives de l’écart lié et vérifier leur clôture sur le terrain.'] : []),
        'Partager le retour d’expérience avec les services et exploitants concernés et archiver le rapport d’enquête.',
      ],
    })
    if (sectionAnalyse) sections.push(sectionAnalyse)
    sections.push({ titre: 'Recommandations', blocs: [{ type: 'paragraphe', texte: ecartLie?.pac?.observations || "Recommandations en cours d'élaboration." }] })
    sections.push({
      titre: "Signature de l'inspecteur responsable",
      blocs: [{ type: 'signatures', items: [{ nom: inspecteur ? `${inspecteur.prenom} ${inspecteur.nom}` : 'Inspecteur non assigné', fonction: `Inspecteur — ANACIM • ${formatDateCourte(new Date())}` }] }],
    })
    return {
      meta: {
        titre: "RAPPORT D'ÉVÉNEMENT DE SÉCURITÉ",
        sousTitre: aerodromeNom,
        reference: evt.reference,
        date: new Date().toLocaleDateString('fr-FR'),
        module: 'Événements',
        aerodrome: aerodromeNom,
        ...(inspecteur ? { redacteur: `${inspecteur.prenom} ${inspecteur.nom}` } : {}),
        confidentialite: 'Document confidentiel — diffusion restreinte',
      },
      resume: [
        { type: 'paragraphe', texte: `Le présent rapport documente l'événement de sécurité ${evt.reference} survenu le ${evt.date} à ${evt.heure} sur l'aérodrome ${aerodromeNom}. De type « ${evt.type} » et de gravité « ${graviteLabel} », il est localisé à : ${evt.localisation}. ${evt.description || ''}` },
        { type: 'kpis', items: [
          { valeur: graviteLabel, libelle: 'Gravité', ton: evt.gravite === 'CRITIQUE' ? 'danger' : evt.gravite === 'ORANGE' ? 'warning' : 'info' },
          { valeur: evt.date || '—', libelle: 'Date', ton: 'primary' },
          { valeur: evt.reference, libelle: 'Référence', ton: 'primary' },
        ] },
      ],
      sections,
      annexes: [],
    }
  }, [evt, aerodromeNom, ecartLie, inspecteur])

  const handlePrint = async () => {
    try {
      const { rendreRapportPdf } = await import('@/lib/documents/rapports')
      const blob = await rendreRapportPdf(construireRapportEvenement())
      const url = URL.createObjectURL(blob)
      const win = window.open(url, '_blank')
      if (!win) { URL.revokeObjectURL(url); alert("Veuillez autoriser les popups pour l'impression."); return }
    } catch (err) {
      console.error('[EvenementRapport] Échec impression:', err)
    }
  }

  const handleDownload = async () => {
    setIsExporting(true)
    try {
      const { rendreRapportPdf } = await import('@/lib/documents/rapports')
      const blob = await rendreRapportPdf(construireRapportEvenement())
      downloadBlob(blob, `rapport-${evt.reference}.pdf`)
    } catch (err) {
      console.error('[EvenementRapport] Échec export PDF:', err)
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="bg-background rounded-2xl overflow-hidden shadow-2xl border border-border border-t-4 border-t-brand">
      <div className="modal-header border-b border-border bg-brand-soft">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand flex items-center justify-center">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="modal-title text-base">Rapport d'événement</div>
            <div className="text-xs text-muted-foreground">{evt.reference} — {evt.type}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handlePrint} className="btn btn-secondary btn-sm gap-1">
            <Printer className="w-3.5 h-3.5" />Imprimer
          </button>
          <button onClick={handleDownload} disabled={isExporting} className="btn btn-primary btn-sm gap-1">
            {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {isExporting ? 'Génération...' : 'Télécharger'}
          </button>
          {onClose && <button aria-label="Fermer" className="modal-close" onClick={onClose}><X className="w-4 h-4" /></button>}
        </div>
      </div>

      <div className="modal-body p-8">
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-4 mb-4">
            <div className="w-16 h-16 rounded-full bg-brand flex items-center justify-center text-brand-foreground font-bold text-xl">AN</div>
            <div>
              <p className="text-small font-medium text-muted-foreground">REPUBLIQUE DU SÉNÉGAL</p>
              <p className="text-base font-semibold text-foreground">Agence Nationale de l'Aviation Civile et de la Météorologie</p>
              <p className="text-xs text-muted-foreground">ANACIM</p>
            </div>
          </div>
          <div className="border-2 border-brand py-3 px-6 inline-block rounded-xl">
            <p className="text-lg font-bold tracking-wide text-brand">RAPPORT D'ÉVÉNEMENT DE SÉCURITÉ</p>
            <p className="text-small font-medium mt-1">Référence: {evt.reference}</p>
            <p className="text-small text-muted-foreground">Date: {evt.date} à {evt.heure}</p>
          </div>
        </div>

        <div className="border-t border-border my-6" />

        <section className="mb-6">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-3 text-brand">1. Identification de l'événement</h2>
          <div className="grid grid-cols-2 gap-x-8 gap-y-3 text-small">
            <div><span className="font-medium text-muted-foreground">Type d'événement:</span> {evt.type}</div>
            <div><span className="font-medium text-muted-foreground">Niveau de gravité:</span> <strong>{GRAVITE_LABELS[evt.gravite] || evt.gravite}</strong></div>
            <div><span className="font-medium text-muted-foreground">Aérodrome:</span> {aerodromeNom}</div>
            <div><span className="font-medium text-muted-foreground">Date et heure:</span> {evt.date} à {evt.heure} UTC</div>
            <div className="col-span-2"><span className="font-medium text-muted-foreground">Localisation précise:</span> {evt.localisation}</div>
            <div><span className="font-medium text-muted-foreground">Référence rapport:</span> {evt.reference}</div>
          </div>
        </section>

        <section className="mb-6">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-3 text-brand">2. Description des faits</h2>
          <p className="text-small leading-relaxed">{evt.description}</p>
        </section>

        <section className="mb-6">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-3 text-brand">3. Parties impliquées</h2>
          {evt.aeronef && (
            <div className="mb-4">
              <p className="text-small font-medium mb-2 text-brand">Aéronef impliqué:</p>
              <div className="grid grid-cols-3 gap-4 text-small pl-4">
                <div><span className="text-muted-foreground">Immatriculation:</span> {evt.aeronef.immatriculation}</div>
                <div><span className="text-muted-foreground">Type:</span> {evt.aeronef.type}</div>
                <div><span className="text-muted-foreground">Exploitant:</span> {evt.aeronef.exploitant}</div>
              </div>
            </div>
          )}
          {evt.blesses && (
            <div className="mb-4">
              <p className="text-small font-medium mb-2 text-brand">Bilan humain:</p>
              <div className="grid grid-cols-4 gap-4 text-small pl-4">
                <div><span className="text-muted-foreground">Décès:</span> {evt.blesses.mortels}</div>
                <div><span className="text-muted-foreground">Graves:</span> {evt.blesses.graves}</div>
                <div><span className="text-muted-foreground">Légers:</span> {evt.blesses.legers}</div>
                <div><span className="text-muted-foreground">Indemnes:</span> {evt.blesses.indemnes}</div>
              </div>
            </div>
          )}
          <div>
            <p className="text-small font-medium mb-2 text-brand">Services alertés:</p>
            <ul className="list-disc pl-8 text-small">{evt.services_alertes.map((s, i) => <li key={i}>{s}</li>)}</ul>
          </div>
        </section>

        <section className="mb-6">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-3 text-brand">4. Actions immédiates</h2>
          <p className="text-small leading-relaxed">{evt.actions_immediates}</p>
        </section>

        <section className="mb-6">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-3 text-brand">5. Analyse des causes</h2>
          {ecartLie ? (
            <div>
              <p className="text-small font-medium mb-2">Écart lié: <span className="font-mono">{ecartLie.reference}</span></p>
              <p className="text-small leading-relaxed">{ecartLie.libelle}</p>
              {ecartLie.pac?.actions?.length ? (
                <div className="mt-3">
                  <p className="text-small font-medium mb-1">Actions correctives:</p>
                  <ul className="list-disc pl-6 text-small space-y-1">
                    {ecartLie.pac.actions.map((action: any, idx: number) => (
                      <li key={idx}>{action.description} — Resp: {action.responsable}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-small leading-relaxed text-muted-foreground italic">Analyse en cours — rapport d'investigation à joindre après clôture de l'enquête.</p>
          )}
        </section>

        <section className="mb-6">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-3 text-brand">6. Recommandations</h2>
          {ecartLie?.pac?.observations ? <p className="text-small leading-relaxed">{ecartLie.pac.observations}</p>
            : <p className="text-small leading-relaxed text-muted-foreground italic">Recommandations en cours d'élaboration.</p>}
        </section>

        <section className="mb-8">
          <h2 className="text-base font-bold uppercase tracking-wide border-b border-brand pb-1 mb-4 text-brand">7. Signature de l'inspecteur responsable</h2>
          <div className="grid grid-cols-2 gap-8">
            <div>
              <p className="text-small font-medium text-muted-foreground">Nom:</p>
              <p className="text-small mt-1">{inspecteur ? `${inspecteur.prenom} ${inspecteur.nom}` : 'Inspecteur non assigné'}</p>
              <p className="text-small font-medium mt-3 text-muted-foreground">Qualité:</p>
              <p className="text-small mt-1">Inspecteur — ANACIM</p>
              <p className="text-small font-medium mt-3 text-muted-foreground">Date:</p>
              <p className="text-small mt-1">{formatDateCourte(new Date())}</p>
            </div>
            <div>
              <p className="text-small font-medium mb-8 text-muted-foreground">Signature:</p>
              <div className="border-b border-border w-48 mt-12" />
              <p className="text-xs text-muted-foreground mt-1">Signature et cachet ANACIM</p>
            </div>
          </div>
        </section>

        <div className="border-t border-border" />
        <footer className="mt-4 text-center text-xs text-muted-foreground">ANACIM — Document officiel — {evt.reference} — Dakar, Sénégal</footer>
      </div>
    </div>
  )
}

export { EvenementRapport }
export default EvenementRapport