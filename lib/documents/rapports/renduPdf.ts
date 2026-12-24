// lib/documents/rapportIA/renduPdf.ts
// Rendu PDF d'un rapport IA normalisé. Garantit dans TOUS les rapports :
// page de garde (avec logo ANACIM), sommaire paginé, résumé exécutif,
// en-tête ANACIM et numérotation des pages.
// Typographie : titres 16, sous-titres 14, corps 12 (Times New Roman).

'use client'

import { creerRapportPdf, PDF_COLORS, type RGB } from '@/lib/services/pdfRapport'
import { textePdf } from '@/lib/pdfText'
import { lireBrandingPdf } from '@/lib/parametres/branding'
import { chargerLogoAnacim, chargerLogoAerorisq, type LogoAnacim, type LogoAerorisq } from './logo'
import {
  TAILLE_CORPS_RAPPORT,
  TAILLE_NOTE_RAPPORT,
  TAILLE_SOUS_TITRE_RAPPORT,
  TAILLE_TITRE_RAPPORT,
} from './theme'
import type {
  BlocRapportIA,
  RapportIANormalise,
  TonRapport,
} from './modele'

export {
  TAILLE_CORPS_RAPPORT,
  TAILLE_NOTE_RAPPORT,
  TAILLE_SOUS_TITRE_RAPPORT,
  TAILLE_TITRE_RAPPORT,
} from './theme'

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
    { id: 'resume', libelle: rapport.meta.titreResume?.trim() || 'Résumé exécutif' },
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
      if (bloc.segments && bloc.segments.length > 0) {
        pdf.richParagraph(bloc.segments, TAILLE_CORPS_RAPPORT, {
          ...(bloc.alignement ? { alignement: bloc.alignement } : {}),
          ...(bloc.interligne ? { interligne: bloc.interligne } : {}),
          ...(bloc.espaceAvant !== undefined ? { espaceAvant: bloc.espaceAvant } : {}),
          ...(bloc.espaceApres !== undefined ? { espaceApres: bloc.espaceApres } : {}),
        })
      } else {
        for (const morceau of bloc.texte.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)) {
          pdf.paragraph(morceau, TAILLE_CORPS_RAPPORT)
        }
      }
    } else if (bloc.type === 'puces') {
      if (bloc.itemsSegments && bloc.itemsSegments.length > 0) {
        pdf.richBulletList(bloc.itemsSegments, TAILLE_CORPS_RAPPORT, {
          ordonnee: bloc.ordonnee,
          niveaux: bloc.niveaux,
        })
      } else {
        pdf.bulletList(bloc.items, TAILLE_CORPS_RAPPORT)
      }
    } else if (bloc.type === 'sousTitre') {
      pdf.subHeading(bloc.texte, { size: TAILLE_SOUS_TITRE_RAPPORT })
    } else if (bloc.type === 'tableau') {
      if (bloc.titre) {
        pdf.subHeading(bloc.titre, { size: TAILLE_SOUS_TITRE_RAPPORT, color: PDF_COLORS.gray })
      }
      const largeurTable = pdf.contentW - 4
      const poids = bloc.largeurs && bloc.largeurs.length === bloc.entetes.length ? bloc.largeurs : null
      const totalPoids = poids ? poids.reduce((s, w) => s + w, 0) : 0
      const columnStyles = poids && totalPoids > 0
        ? Object.fromEntries(poids.map((w, i) => [i, { cellWidth: (w / totalPoids) * largeurTable }]))
        : undefined
      pdf.table({
        head: [bloc.entetes],
        body: bloc.lignes,
        fontSize: TAILLE_CORPS_RAPPORT,
        headFontSize: TAILLE_CORPS_RAPPORT,
        tableWidth: largeurTable,
        ...(columnStyles ? { columnStyles } : {}),
      })
      if (bloc.note) pdf.paragraph(bloc.note, TAILLE_NOTE_RAPPORT, { color: PDF_COLORS.gray, italic: true })
      pdf.setY(pdf.y + 2)
    } else if (bloc.type === 'kpis') {
      const colsKpi = bloc.items.length <= 5 ? bloc.items.length : 4
      pdf.kpiBoxes(
        bloc.items.map(it => ({
          value: it.valeur,
          label: it.libelle,
          color: COULEUR_TON[it.ton || 'primary'],
        })),
        { cols: Math.max(1, colsKpi), valueSize: TAILLE_TITRE_RAPPORT, labelSize: 10 },
      )
    } else if (bloc.type === 'graphique') {
      if (bloc.titre) pdf.subHeading(bloc.titre, { size: TAILLE_SOUS_TITRE_RAPPORT })
      if (bloc.variante === 'ligne') {
        pdf.lineChart(
          bloc.items.map(it => ({
            label: it.libelle,
            value: it.valeur,
            ...(it.affichage ? { affichage: it.affichage } : {}),
            ...(it.ton ? { color: COULEUR_TON[it.ton] } : {}),
          })),
          {
            ...(bloc.max ? { max: bloc.max } : {}),
            color: COULEUR_TON[bloc.ton || 'primary'],
            showValues: true,
            fontSize: TAILLE_CORPS_RAPPORT,
          },
        )
      } else {
        pdf.barChart(
          bloc.items.map(it => ({
            label: it.libelle,
            value: it.valeur,
            color: COULEUR_TON[it.ton || bloc.ton || 'primary'],
            ...(it.affichage ? { affichage: it.affichage } : {}),
          })),
          {
            showValues: true,
            ...(bloc.max ? { max: bloc.max } : {}),
            labelWidth: 64,
            fontSize: TAILLE_CORPS_RAPPORT,
            valueSize: TAILLE_CORPS_RAPPORT,
          },
        )
      }
      if (bloc.note) pdf.paragraph(bloc.note, TAILLE_NOTE_RAPPORT, { color: PDF_COLORS.gray, italic: true })
    } else if (bloc.type === 'encadre') {
      pdf.infoBox(bloc.texte, {
        ...(bloc.titre ? { title: bloc.titre } : {}),
        tone: couleurEncadre(bloc.ton || 'info'),
        size: TAILLE_CORPS_RAPPORT,
        titleSize: TAILLE_SOUS_TITRE_RAPPORT,
      })
    } else if (bloc.type === 'note') {
      pdf.paragraph(bloc.texte, TAILLE_NOTE_RAPPORT, { color: PDF_COLORS.gray, italic: true })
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
  pdf.subHeading('Signatures', { size: TAILLE_SOUS_TITRE_RAPPORT })
  const doc = pdf.doc
  const colW = pdf.contentW / 2
  for (let i = 0; i < items.length; i += 2) {
    pdf.ensure(24)
    const yBase = pdf.y
    for (let col = 0; col < 2; col++) {
      const item = items[i + col]
      if (!item) continue
      const x = pdf.margin + col * colW
      doc.setFont('times', 'bold')
      doc.setFontSize(TAILLE_CORPS_RAPPORT)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text(textePdf(item.nom), x, yBase + 4)
      if (item.fonction) {
        doc.setFont('times', 'normal')
        doc.setFontSize(TAILLE_NOTE_RAPPORT)
        doc.setTextColor(...PDF_COLORS.gray)
        const lignes = doc.splitTextToSize(textePdf(item.fonction), colW - 8) as string[]
        lignes.slice(0, 2).forEach((l, idx) => doc.text(l, x, yBase + 9 + idx * 4.1))
      }
      doc.setDrawColor(0x48, 0x56, 0x6e)
      doc.setLineWidth(0.4)
      doc.line(x, yBase + 19, x + colW - 8, yBase + 19)
    }
    pdf.setY(yBase + 24)
  }
  pdf.setY(pdf.y + 2)
}

function dessinerEntetesEtPieds(
  pdf: Awaited<ReturnType<typeof creerRapportPdf>>,
  rapport: RapportIANormalise,
  logo: LogoAnacim | null,
  logoAerorisq: LogoAerorisq | null,
) {
  const doc = pdf.doc
  const total = doc.getNumberOfPages()
  const branding = lireBrandingPdf()
  const titreCourt = textePdf(rapport.meta.titre)
  const reference = rapport.meta.reference ? textePdf(rapport.meta.reference) : ''
  const pied = rapport.meta.confidentialite || branding.mentionConfidentialite || 'Document confidentiel'
  let ratioLogo = 1.4286
  if (logo) {
    try {
      const props = (doc as any).getImageProperties?.(logo.dataUrl)
      if (props?.width && props?.height) ratioLogo = props.width / props.height
    } catch { /* ratio par défaut */ }
  }
  const hLogo = 8
  const wLogo = hLogo * ratioLogo
  const decalageEntete = logo ? wLogo + 2.5 : 0

  for (let i = 2; i <= total; i++) {
    doc.setPage(i)
    if (logo) {
      try {
        doc.addImage(logo.dataUrl, logo.format, pdf.margin, 6.8, wLogo, hLogo)
      } catch { /* logo ignoré */ }
    }
    // En-tête ANACIM sur chaque page de contenu (la page de garde porte l'en-tête institutionnel complet).
    doc.setFont('times', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(
      textePdf(`${branding.nomOrganisme || 'ANACIM'} — Direction de la Navigation Aérienne et des Aérodromes`),
      pdf.margin + decalageEntete,
      10.5,
    )
    doc.setFont('times', 'normal')
    doc.setFontSize(7.5)
    doc.text(textePdf(branding.ligneInstitutionnelle1 || 'République du Sénégal'), pdf.pageW - pdf.margin, 10.5, { align: 'right' })
    doc.setTextColor(...PDF_COLORS.gray)
    const placeTitre = pdf.contentW - decalageEntete - (reference ? 58 : 4)
    const lignesTitre = (doc.splitTextToSize(titreCourt, Math.max(40, placeTitre)) as string[])
    doc.text(lignesTitre[0] || titreCourt.slice(0, 72), pdf.margin + decalageEntete, 14.5)
    if (reference) doc.text(`Réf. : ${reference}`, pdf.pageW - pdf.margin, 14.5, { align: 'right' })
    doc.setDrawColor(...PDF_COLORS.primary)
    doc.setLineWidth(0.35)
    doc.line(pdf.margin, 16.8, pdf.pageW - pdf.margin, 16.8)
  }
  const totalFinal = doc.getNumberOfPages()
  const piedGauche = reference
    ? (/^ANACIM\b/i.test(reference) ? `Réf. ${reference}` : `ANACIM — ${reference}`)
    : 'ANACIM — Document institutionnel'
  for (let i = 1; i <= totalFinal; i++) {
    doc.setPage(i)
    const yPied = pdf.pageH - 10
    doc.setFont('times', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(textePdf(piedGauche), pdf.margin, yPied)
    doc.text(`Page ${i} / ${totalFinal}`, pdf.pageW - pdf.margin, yPied, { align: 'right' })
    doc.setFontSize(7)
    doc.setTextColor(...PDF_COLORS.gray)
    const mentionGauche = branding.piedPage ? branding.piedPage : pied
    // La page de garde porte déjà son co-branding AERORISQ en pied de garde :
    // on n'ajoute la mention qu'aux pages de contenu.
    const avecCobrand = i > 1
    const mentionPied = avecCobrand
      ? textePdf(`${mentionGauche} · Propulsé par AERORISQ IA`)
      : textePdf(mentionGauche)
    const largeurTexte = doc.getTextWidth(mentionPied)
    const iconeTaille = avecCobrand && logoAerorisq ? 3 : 0
    const iconeEcart = iconeTaille ? 1.6 : 0
    const largeurTotale = iconeTaille + iconeEcart + largeurTexte
    const departX = Math.max(pdf.margin, pdf.pageW / 2 - largeurTotale / 2)
    if (iconeTaille && logoAerorisq) {
      try {
        doc.addImage(logoAerorisq.dataUrl, logoAerorisq.format, departX, yPied + 0.7, iconeTaille, iconeTaille)
      } catch { /* emblème ignoré */ }
    }
    doc.text(mentionPied, departX + iconeTaille + iconeEcart, yPied + 3.5)
  }
}

async function construirePasse(
  rapport: RapportIANormalise,
  logo: LogoAnacim | null,
  logoAerorisq: LogoAerorisq | null,
  pagesToc?: Record<string, number>,
): Promise<{ blob: Blob; pages: Record<string, number> }> {
  const pdf = await creerRapportPdf({ margin: 24 })
  const meta = rapport.meta
  const dateAffichee = meta.date || new Date().toLocaleDateString('fr-FR')
  const mandataireAffiche = meta.mandataire
    ? (meta.fonctionMandataire ? `${meta.mandataire} — ${meta.fonctionMandataire}` : meta.mandataire)
    : undefined
  const metaCouverture: Array<[string, string]> = [
    ['Date', dateAffichee],
    ...(meta.referentiel ? [['Référentiel', meta.referentiel] as [string, string]] : []),
    ...(meta.module ? [['Module', meta.module] as [string, string]] : []),
    ...(meta.aerodrome ? [['Aérodrome / objet', meta.aerodrome] as [string, string]] : []),
    ...(mandataireAffiche ? [['Mandataire', mandataireAffiche] as [string, string]] : []),
    ...(meta.redacteur ? [['Rédacteur', meta.redacteur] as [string, string]] : []),
    ...(meta.destinataire ? [['Destinataire', meta.destinataire] as [string, string]] : []),
  ]
  pdf.coverPage({
    titre: meta.titre,
    ...(meta.sousTitre ? { sousTitre: meta.sousTitre } : {}),
    ...(meta.reference ? { ref: meta.reference } : {}),
    ...(meta.ministere ? { ministere: meta.ministere } : {}),
    ...(meta.direction ? { direction: meta.direction } : {}),
    meta: metaCouverture,
    ...(meta.confidentialite ? { confidentialite: meta.confidentialite } : {}),
    logoDataUrl: logo?.dataUrl ?? null,
    logoAerorisqDataUrl: logoAerorisq?.dataUrl ?? null,
    titreSize: TAILLE_TITRE_RAPPORT,
    sousTitreSize: TAILLE_SOUS_TITRE_RAPPORT,
    metaSize: TAILLE_CORPS_RAPPORT,
  })

  // ── SOMMAIRE paginé (toujours présent) ─────────────────────────────
  pdf.addPage()
  pdf.sectionTitle('SOMMAIRE', { size: TAILLE_TITRE_RAPPORT })
  const entrees = construireSommaire(rapport)
  const doc = pdf.doc
  for (const entree of entrees) {
    pdf.ensure(7.5)
    doc.setFont('times', 'normal')
    doc.setFontSize(TAILLE_CORPS_RAPPORT)
    doc.setTextColor(...PDF_COLORS.dark)
    const lignes = doc.splitTextToSize(textePdf(entree.libelle), pdf.contentW - 16) as string[]
    const yEntree = pdf.y
    lignes.forEach((l, idx) => doc.text(l, pdf.margin, yEntree + idx * 6))
    const numero = pagesToc?.[entree.id] ? String(pagesToc[entree.id]) : '—'
    doc.setFont('times', 'bold')
    doc.text(numero, pdf.pageW - pdf.margin, yEntree, { align: 'right' })
    pdf.setY(yEntree + lignes.length * 6 + 2.6)
  }
  pdf.setY(pdf.y + 2)
  pdf.paragraph(
    'Ce sommaire indique la page de début de chaque partie du rapport.',
    TAILLE_NOTE_RAPPORT,
    { color: PDF_COLORS.gray, italic: true },
  )

  const pages: Record<string, number> = {}

  // ── RÉSUMÉ EXÉCUTIF (toujours présent) ─────────────────────────────
  pdf.addPage()
  pages.resume = pdf.page
  pdf.sectionTitle((rapport.meta.titreResume?.trim() || 'RÉSUMÉ EXÉCUTIF').toUpperCase(), { size: TAILLE_TITRE_RAPPORT })
  rendreBlocs(pdf, rapport.resume)

  // ── SECTIONS ───────────────────────────────────────────────────────
  rapport.sections.forEach((section, index) => {
    pdf.addPage()
    pages[`section-${index}`] = pdf.page
    pdf.sectionTitle(`${index + 1}. ${section.titre}`, { size: TAILLE_TITRE_RAPPORT })
    rendreBlocs(pdf, section.blocs)
  })

  // ── ANNEXES ────────────────────────────────────────────────────────
  rapport.annexes.forEach((annexe, index) => {
    pdf.addPage()
    pages[`annexe-${index}`] = pdf.page
    pdf.sectionTitle(`ANNEXE ${String.fromCharCode(65 + index)} — ${annexe.titre}`, { size: TAILLE_TITRE_RAPPORT })
    rendreBlocs(pdf, annexe.blocs)
  })

  dessinerEntetesEtPieds(pdf, rapport, logo, logoAerorisq)
  return { blob: pdf.blob(), pages }
}

export async function rendreRapportIAPdf(rapport: RapportIANormalise): Promise<Blob> {
  const [logo, logoAerorisq] = await Promise.all([chargerLogoAnacim(), chargerLogoAerorisq()])
  const passe1 = await construirePasse(rapport, logo, logoAerorisq)
  const passe2 = await construirePasse(rapport, logo, logoAerorisq, passe1.pages)
  const stable = JSON.stringify(passe1.pages) === JSON.stringify(passe2.pages)
  if (stable) return passe2.blob
  // Rare : la taille du sommaire a décalé la pagination → une dernière passe.
  const passe3 = await construirePasse(rapport, logo, logoAerorisq, passe2.pages)
  return passe3.blob
}
