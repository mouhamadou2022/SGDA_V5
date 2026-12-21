// lib/documents/rapportIA/renduPdf.ts
// Rendu PDF d'un rapport IA normalisé. Garantit dans TOUS les rapports :
// page de garde institutionnelle, sommaire paginé, résumé exécutif, en-tête
// ANACIM et numérotation des pages. Le contenu des sections vient de l'IA.

'use client'

import { creerRapportPdf, PDF_COLORS, type RGB } from '@/lib/services/pdfRapport'
import { textePdf } from '@/lib/pdfText'
import { lireBrandingPdf } from '@/lib/parametres/branding'
import type {
  BlocRapportIA,
  RapportIANormalise,
  SectionRapportIA,
  TonRapport,
} from './modele'

const COULEUR_TON: Record<TonRapport, RGB> = {
  primary: PDF_COLORS.primary,
  success: PDF_COLORS.green,
  warning: PDF_COLORS.amber,
  danger: PDF_COLORS.red,
  info: PDF_COLORS.blue,
}

type EntreeSommaire = { id: string; libelle: string }

export function construireSommaire(rapport: RapportIANormalise): EntreeSommaire[] {
  return [
    { id: 'resume', libelle: 'Résumé exécutif' },
    ...rapport.sections.map((s, i) => ({ id: `section-${i}`, libelle: `${i + 1}. ${s.titre}` })),
    ...rapport.annexes.map((a, i) => ({ id: `annexe-${i}`, libelle: `Annexe ${String.fromCharCode(65 + i)} — ${a.titre}` })),
  ]
}

function couleurEncadre(ton: 'info' | 'success' | 'warning' | 'danger'): 'blue' | 'green' | 'amber' | 'red' {
  if (ton === 'success') return 'green'
  if (ton === 'warning') return 'amber'
  if (ton === 'danger') return 'red'
  return 'blue'
}

function rendreBlocs(pdf: Awaited<ReturnType<typeof creerRapportPdf>>, blocs: BlocRapportIA[]) {
  for (const bloc of blocs) {
    if (bloc.type === 'paragraphe') {
      for (const morceau of bloc.texte.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)) {
        pdf.paragraph(morceau, 10)
      }
    } else if (bloc.type === 'puces') {
      pdf.bulletList(bloc.items, 9.5)
    } else if (bloc.type === 'sousTitre') {
      pdf.subHeading(bloc.texte)
    } else if (bloc.type === 'tableau') {
      if (bloc.titre) pdf.paragraph(bloc.titre, 9.5, { bold: true, color: PDF_COLORS.gray })
      const dense = bloc.entetes.length >= 6
      pdf.table({
        head: [bloc.entetes],
        body: bloc.lignes,
        fontSize: dense ? 7 : 8,
        headFontSize: dense ? 7.2 : 8,
        tableWidth: pdf.contentW - 4,
      })
      if (bloc.note) pdf.paragraph(bloc.note, 8, { color: PDF_COLORS.gray, italic: true })
      pdf.setY(pdf.y + 2)
    } else if (bloc.type === 'kpis') {
      pdf.kpiBoxes(
        bloc.items.map(it => ({
          value: it.valeur,
          label: it.libelle,
          color: COULEUR_TON[it.ton || 'primary'],
        })),
        { cols: Math.min(4, bloc.items.length) },
      )
    } else if (bloc.type === 'graphique') {
      pdf.barChart(
        bloc.items.map(it => ({
          label: it.libelle,
          value: it.valeur,
          color: COULEUR_TON[it.ton || 'primary'],
          ...(it.affichage ? { affichage: it.affichage } : {}),
        })),
        { title: bloc.titre, showValues: true },
      )
      if (bloc.note) pdf.paragraph(bloc.note, 8, { color: PDF_COLORS.gray, italic: true })
    } else if (bloc.type === 'encadre') {
      pdf.infoBox(bloc.texte, {
        ...(bloc.titre ? { title: bloc.titre } : {}),
        tone: couleurEncadre(bloc.ton || 'info'),
      })
    } else if (bloc.type === 'note') {
      pdf.paragraph(bloc.texte, 8, { color: PDF_COLORS.gray, italic: true })
    } else if (bloc.type === 'signatures') {
      rendreSignatures(pdf, bloc.items)
    }
  }
}

function rendreSignatures(
  pdf: Awaited<ReturnType<typeof creerRapportPdf>>,
  items: Array<{ nom: string; fonction?: string }>,
) {
  if (items.length === 0) return
  pdf.subHeading('Signatures')
  const doc = pdf.doc
  const colW = pdf.contentW / 2
  for (let i = 0; i < items.length; i += 2) {
    pdf.ensure(22)
    const yBase = pdf.y
    for (let col = 0; col < 2; col++) {
      const item = items[i + col]
      if (!item) continue
      const x = pdf.margin + col * colW
      doc.setFont('times', 'bold')
      doc.setFontSize(9.5)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text(textePdf(item.nom), x, yBase + 4)
      if (item.fonction) {
        doc.setFont('times', 'normal')
        doc.setFontSize(8)
        doc.setTextColor(...PDF_COLORS.gray)
        const lignes = doc.splitTextToSize(textePdf(item.fonction), colW - 8) as string[]
        lignes.slice(0, 2).forEach((l, idx) => doc.text(l, x, yBase + 8 + idx * 3.6))
      }
      doc.setDrawColor(0x48, 0x56, 0x6e)
      doc.setLineWidth(0.4)
      doc.line(x, yBase + 17, x + colW - 8, yBase + 17)
    }
    pdf.setY(yBase + 22)
  }
  pdf.setY(pdf.y + 2)
}

function dessinerEntetesEtPieds(
  pdf: Awaited<ReturnType<typeof creerRapportPdf>>,
  rapport: RapportIANormalise,
) {
  const doc = pdf.doc
  const total = doc.getNumberOfPages()
  const branding = lireBrandingPdf()
  const titreCourt = textePdf(rapport.meta.titre).slice(0, 96)
  const reference = rapport.meta.reference ? textePdf(rapport.meta.reference) : ''
  const pied = rapport.meta.confidentialite || branding.mentionConfidentialite || 'Document confidentiel'
  for (let i = 2; i <= total; i++) {
    doc.setPage(i)
    // En-tête ANACIM sur chaque page de contenu (la page de garde porte l'en-tête institutionnel complet).
    doc.setFont('times', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(
      textePdf(`${branding.nomOrganisme || 'ANACIM'} — Direction de la Navigation Aérienne et des Aérodromes`),
      pdf.margin,
      10.5,
    )
    doc.setFont('times', 'normal')
    doc.setFontSize(7.5)
    doc.text(textePdf(branding.ligneInstitutionnelle1 || 'République du Sénégal'), pdf.pageW - pdf.margin, 10.5, { align: 'right' })
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(titreCourt, pdf.margin, 14.5)
    if (reference) doc.text(`Réf. : ${reference}`, pdf.pageW - pdf.margin, 14.5, { align: 'right' })
    doc.setDrawColor(...PDF_COLORS.primary)
    doc.setLineWidth(0.35)
    doc.line(pdf.margin, 16.8, pdf.pageW - pdf.margin, 16.8)
  }
  const totalFinal = doc.getNumberOfPages()
  for (let i = 1; i <= totalFinal; i++) {
    doc.setPage(i)
    const yPied = pdf.pageH - 10
    doc.setFont('times', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(textePdf(`ANACIM — ${reference || 'Document institutionnel'}`), pdf.margin, yPied)
    doc.text(`Page ${i} / ${totalFinal}`, pdf.pageW - pdf.margin, yPied, { align: 'right' })
    doc.setFontSize(7)
    if (branding.piedPage) {
      doc.text(textePdf(branding.piedPage), pdf.pageW / 2, yPied + 3.5, { align: 'center' })
    } else {
      doc.setTextColor(...PDF_COLORS.gray)
      doc.text(textePdf(pied), pdf.pageW / 2, yPied + 3.5, { align: 'center' })
    }
  }
}

async function construirePasse(
  rapport: RapportIANormalise,
  pagesToc?: Record<string, number>,
): Promise<{ blob: Blob; pages: Record<string, number> }> {
  const pdf = await creerRapportPdf({ margin: 24 })
  const meta = rapport.meta
  const dateAffichee = meta.date || new Date().toLocaleDateString('fr-FR')
  const metaCouverture: Array<[string, string]> = [
    ['Date', dateAffichee],
    ...(meta.module ? [['Module', meta.module] as [string, string]] : []),
    ...(meta.aerodrome ? [['Aérodrome / objet', meta.aerodrome] as [string, string]] : []),
    ...(meta.redacteur ? [['Rédacteur', meta.redacteur] as [string, string]] : []),
    ...(meta.destinataire ? [['Destinataire', meta.destinataire] as [string, string]] : []),
    ['Résumé', 'Résumé exécutif, analyse détaillée et recommandations'],
  ]
  pdf.coverPage({
    titre: meta.titre,
    ...(meta.sousTitre ? { sousTitre: meta.sousTitre } : {}),
    ...(meta.reference ? { ref: meta.reference } : {}),
    meta: metaCouverture,
    ...(meta.confidentialite ? { confidentialite: meta.confidentialite } : {}),
  })

  // ── SOMMAIRE paginé (toujours présent) ─────────────────────────────
  pdf.addPage()
  pdf.sectionTitle('SOMMAIRE')
  const entrees = construireSommaire(rapport)
  const doc = pdf.doc
  for (const entree of entrees) {
    pdf.ensure(6.5)
    doc.setFont('times', 'normal')
    doc.setFontSize(10.5)
    doc.setTextColor(...PDF_COLORS.dark)
    const lignes = doc.splitTextToSize(textePdf(entree.libelle), pdf.contentW - 16) as string[]
    const yEntree = pdf.y
    lignes.forEach((l, idx) => doc.text(l, pdf.margin, yEntree + idx * 5.2))
    const numero = pagesToc?.[entree.id] ? String(pagesToc[entree.id]) : '—'
    doc.setFont('times', 'bold')
    doc.text(numero, pdf.pageW - pdf.margin, yEntree, { align: 'right' })
    pdf.setY(yEntree + lignes.length * 5.2 + 2.4)
  }
  pdf.setY(pdf.y + 2)
  pdf.paragraph(
    'Ce sommaire indique la page de début de chaque partie du rapport.',
    8,
    { color: PDF_COLORS.gray, italic: true },
  )

  const pages: Record<string, number> = {}

  // ── RÉSUMÉ EXÉCUTIF (toujours présent) ─────────────────────────────
  pdf.addPage()
  pages.resume = pdf.page
  pdf.sectionTitle('RÉSUMÉ EXÉCUTIF')
  rendreBlocs(pdf, rapport.resume)

  // ── SECTIONS ───────────────────────────────────────────────────────
  rapport.sections.forEach((section, index) => {
    pdf.addPage()
    pages[`section-${index}`] = pdf.page
    pdf.sectionTitle(`${index + 1}. ${section.titre}`)
    rendreBlocs(pdf, section.blocs)
  })

  // ── ANNEXES ────────────────────────────────────────────────────────
  rapport.annexes.forEach((annexe, index) => {
    pdf.addPage()
    pages[`annexe-${index}`] = pdf.page
    pdf.sectionTitle(`ANNEXE ${String.fromCharCode(65 + index)} — ${annexe.titre}`)
    rendreBlocs(pdf, annexe.blocs)
  })

  dessinerEntetesEtPieds(pdf, rapport)
  return { blob: pdf.blob(), pages }
}

export async function rendreRapportIAPdf(rapport: RapportIANormalise): Promise<Blob> {
  const passe1 = await construirePasse(rapport)
  const passe2 = await construirePasse(rapport, passe1.pages)
  const stable = JSON.stringify(passe1.pages) === JSON.stringify(passe2.pages)
  if (stable) return passe2.blob
  // Rare : la taille du sommaire a décalé la pagination → une dernière passe.
  const passe3 = await construirePasse(rapport, passe2.pages)
  return passe3.blob
}
