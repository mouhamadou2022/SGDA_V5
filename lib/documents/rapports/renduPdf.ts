// lib/documents/rapportIA/renduPdf.ts
// Rendu PDF d'un rapport IA normalisé. Garantit dans TOUS les rapports :
// page de garde (avec logo ANACIM), sommaire paginé, résumé exécutif,
// en-tête ANACIM et numérotation des pages.
// Typographie : titres 16, sous-titres 14, corps 12 (Times New Roman).

'use client'

import { creerRapportPdf, PDF_COLORS, type RGB } from '@/lib/services/pdfRapport'
import { textePdf } from '@/lib/pdfText'
import { lireBrandingPdf } from '@/lib/parametres/branding'
import { chargerLogoAnacim, chargerLogoAerorisq, chargerDrapeauSenegal, type LogoAnacim, type LogoAerorisq } from './logo'
import {
  TAILLE_CORPS_RAPPORT,
  TAILLE_NOTE_RAPPORT,
  TAILLE_SOUS_TITRE_RAPPORT,
  TAILLE_TITRE_RAPPORT,
} from './theme'
import type {
  BlocRapportIA,
  BlocTableau,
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

/**
 * Répartit la largeur utile entre les colonnes quand le bloc n'impose pas de
 * largeurs : les titres et le contenu long pèsent davantage, aucune colonne ne
 * tombe sous un minimum lisible. Le tableau occupe toujours toute la largeur.
 */
function largeursAutomatiques(entetes: string[], lignes: string[][], nbColonnes: number): number[] {
  const poids: number[] = []
  for (let col = 0; col < nbColonnes; col++) {
    const entete = String(entetes[col] ?? '')
    const cellules = lignes
      .map(ligne => String(ligne[col] ?? ''))
      .filter(Boolean)
    const longueurMoyenne = cellules.length > 0
      ? cellules.reduce((somme, cellule) => somme + Math.min(cellule.length, 140), 0) / cellules.length
      : 0
    const longueurMax = cellules.reduce((max, cellule) => Math.max(max, Math.min(cellule.length, 180)), 0)
    poids.push(Math.max(entete.length * 1.15, longueurMoyenne * 0.75, longueurMax * 0.3, 4))
  }
  const total = poids.reduce((somme, p) => somme + p, 0) || 1
  const minimum = nbColonnes >= 8 ? 0.05 : 0.07
  const maximum = 0.46
  const avantBorne = poids.map(p => p / total)
  let parts = avantBorne.map(p => Math.min(maximum, Math.max(minimum, p)))
  // Renormalise après application des bornes, puis réapplique les bornes.
  const somme = parts.reduce((s, p) => s + p, 0) || 1
  parts = parts.map(p => p / somme)
  parts = parts.map(p => Math.min(maximum, Math.max(minimum, p)))
  const sommeFinale = parts.reduce((s, p) => s + p, 0) || 1
  return parts.map(p => p / sommeFinale)
}

function poidsColonnesTableau(bloc: BlocTableau): number[] {
  const nbColonnes = Math.max(bloc.entetes.length, ...bloc.lignes.map(l => l.length))
  if (
    bloc.largeurs
    && bloc.largeurs.length === bloc.entetes.length
    && bloc.largeurs.every(w => Number.isFinite(w) && w > 0)
  ) {
    return bloc.largeurs
  }
  return largeursAutomatiques(bloc.entetes, bloc.lignes, nbColonnes)
}

function tailleEnteteTableau(nbColonnes: number): number {
  return nbColonnes >= 8 ? 8.5 : nbColonnes >= 5 ? 10.5 : TAILLE_CORPS_RAPPORT
}

function nombreLignesCellule(texte: string, largeurColonne: number, taillePolice: number): number {
  const interieur = Math.max(4, largeurColonne - 4)
  const caracteresParLigne = Math.max(4, Math.floor(interieur / (taillePolice * 0.158)))
  return String(texte ?? '').split('\n').reduce((total, ligne) => (
    total + Math.max(1, Math.ceil(ligne.length / caracteresParLigne))
  ), 0)
}

/** Hauteur estimée (mm) d'un tableau = en-tête + première ligne (jamais seule). */
function estimerHautTableau(bloc: BlocTableau, largeurTable: number): number {
  const nbColonnes = Math.max(bloc.entetes.length, ...bloc.lignes.map(l => l.length))
  const poids = poidsColonnesTableau(bloc)
  const totalPoids = poids.reduce((s, w) => s + w, 0) || 1
  const largeursColonnes = poids.map(w => (w / totalPoids) * largeurTable)
  const tailleTete = tailleEnteteTableau(nbColonnes)

  let lignesEntete = 1
  for (let col = 0; col < nbColonnes; col++) {
    lignesEntete = Math.max(
      lignesEntete,
      nombreLignesCellule(bloc.entetes[col] ?? '', largeursColonnes[col] ?? largeurTable, tailleTete),
    )
  }
  const hauteurEntete = lignesEntete * tailleTete * 0.42 + 4

  let lignesPremiereLigne = 1
  const premiere = bloc.lignes[0] ?? []
  for (let col = 0; col < nbColonnes; col++) {
    lignesPremiereLigne = Math.max(
      lignesPremiereLigne,
      nombreLignesCellule(String(premiere[col] ?? ''), largeursColonnes[col] ?? largeurTable, TAILLE_CORPS_RAPPORT),
    )
  }
  const hauteurPremiereLigne = lignesPremiereLigne * TAILLE_CORPS_RAPPORT * 0.42 + 4
  return hauteurEntete + hauteurPremiereLigne + 4
}

function estimerHautSection(section: RapportIANormalise['sections'][number], largeurTable: number): number {
  // Titre de section (1 à 2 lignes) + chapeau + tableau qui suit.
  let hauteur = 24
  const caracteresParLigne = Math.max(20, Math.floor(largeurTable / (TAILLE_CORPS_RAPPORT * 0.158)))
  for (const bloc of section.blocs) {
    if (bloc.type === 'paragraphe') {
      const texte = bloc.texte || (bloc.segments || []).map(s => s.texte).join('')
      const lignes = Math.max(1, Math.ceil(texte.length / caracteresParLigne))
      hauteur += lignes * TAILLE_CORPS_RAPPORT * 0.45 + 3
    } else if (bloc.type === 'sousTitre') {
      hauteur += TAILLE_SOUS_TITRE_RAPPORT * 0.45 + 3
    } else if (bloc.type === 'tableau') {
      hauteur += estimerHautTableau(bloc, largeurTable) + (bloc.titre ? TAILLE_SOUS_TITRE_RAPPORT * 0.45 + 3 : 0)
      break
    } else {
      break
    }
  }
  return hauteur
}

function rendreBlocs(pdf: Awaited<ReturnType<typeof creerRapportPdf>>, blocs: BlocRapportIA[]) {
  for (let index = 0; index < blocs.length; index++) {
    const bloc = blocs[index]
    const precedent = index > 0 ? blocs[index - 1] : null
    const suitBlocDense = !!precedent && (
      precedent.type === 'tableau' ||
      precedent.type === 'graphique' ||
      precedent.type === 'kpis' ||
      precedent.type === 'encadre' ||
      precedent.type === 'puces'
    )
    if (bloc.type === 'paragraphe') {
      if (suitBlocDense) pdf.setY(pdf.y + 1.5)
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
      if (suitBlocDense) pdf.setY(pdf.y + 1.5)
      if (bloc.itemsSegments && bloc.itemsSegments.length > 0) {
        pdf.richBulletList(bloc.itemsSegments, TAILLE_CORPS_RAPPORT, {
          ordonnee: bloc.ordonnee,
          niveaux: bloc.niveaux,
        })
      } else {
        pdf.bulletList(bloc.items, TAILLE_CORPS_RAPPORT)
      }
    } else if (bloc.type === 'sousTitre') {
      // Évite un sous-titre orphelin en bas de page quand un tableau ou un
      // bloc insécable le suit.
      const suivant = blocs[index + 1]
      if (suivant?.type === 'tableau') pdf.ensure(54)
      else if (suivant?.type === 'graphique') {
        pdf.ensure(suivant.variante === 'radar' ? 116 : suivant.variante === 'barres' || !suivant.variante ? 60 : 88)
      } else if (suivant && (suivant.type === 'kpis' || suivant.type === 'encadre')) pdf.ensure(34)
      // Respiration au-dessus d'un sous-titre qui suit du contenu.
      if (index > 0) pdf.setY(pdf.y + 3)
      pdf.subHeading(bloc.texte, { size: TAILLE_SOUS_TITRE_RAPPORT })
      // Marge sous le sous-titre avant le contenu (paragraphe, tableau, graphique).
      pdf.setY(pdf.y + 2)
    } else if (bloc.type === 'tableau') {
      const nbColonnes = Math.max(bloc.entetes.length, ...bloc.lignes.map(l => l.length))
      // Charte unique des rapports : titres 16, sous-titres 14, contenu 12
      // (y compris dans les tableaux), tableau sur toute la largeur utile.
      // Seuls les intitulés de tableaux très larges sont légèrement réduits
      // pour éviter des en-têtes coupés en plein mot.
      const tailleTable = TAILLE_CORPS_RAPPORT
      const tailleEntete = tailleEnteteTableau(nbColonnes)
      const largeurTable = pdf.contentW
      if (!bloc.titre && suitBlocDense) pdf.setY(pdf.y + 1.5)
      // Réserve titre éventuel + en-tête + première ligne réelle : jamais de
      // titre ou d'en-tête seul en bas de page.
      pdf.ensure((bloc.titre ? 6 + TAILLE_SOUS_TITRE_RAPPORT * 0.45 : 0) + estimerHautTableau(bloc, largeurTable))
      if (bloc.titre) {
        pdf.subHeading(bloc.titre, { size: TAILLE_SOUS_TITRE_RAPPORT, color: PDF_COLORS.gray })
        pdf.setY(pdf.y + 1.5)
      }
      const poids = poidsColonnesTableau(bloc)
      const totalPoids = poids.reduce((s, w) => s + w, 0) || 1
      const columnStyles = Object.fromEntries(poids.map((w, i) => [i, { cellWidth: (w / totalPoids) * largeurTable }]))
      pdf.table({
        head: [bloc.entetes],
        body: bloc.lignes,
        fontSize: tailleTable,
        headFontSize: tailleEntete,
        tableWidth: largeurTable,
        columnStyles,
      })
      if (bloc.note) pdf.paragraph(bloc.note, TAILLE_NOTE_RAPPORT, { color: PDF_COLORS.gray, italic: true })
      pdf.setY(pdf.y + 2)
    } else if (bloc.type === 'kpis') {
      const colsKpi = bloc.items.length <= 5 ? bloc.items.length : 4
      if (suitBlocDense) pdf.setY(pdf.y + 1.5)
      pdf.kpiBoxes(
        bloc.items.map(it => ({
          value: it.valeur,
          label: it.libelle,
          color: COULEUR_TON[it.ton || 'primary'],
        })),
        { cols: Math.max(1, colsKpi), valueSize: TAILLE_TITRE_RAPPORT, labelSize: 10 },
      )
    } else if (bloc.type === 'graphique') {
      const variante = bloc.variante || 'barres'
      const nbSeriesCourbes = bloc.series?.length || 0
      const hauteurGraphique = variante === 'jauge'
        ? 78
        : variante === 'anneau'
          ? 74
          : variante === 'radar'
            ? 112
            : variante === 'ligne'
              ? 88
              : variante === 'courbes'
                ? 84 + Math.ceil(nbSeriesCourbes / 2) * 5.4
                : variante === 'empile'
                  ? Math.min(190, Math.max(30, bloc.items.length * 13 + 22))
                  : Math.min(140, Math.max(30, bloc.items.length * 10 + 16))
      if (!bloc.titre && suitBlocDense) pdf.setY(pdf.y + 1.5)
      pdf.ensure(hauteurGraphique + (bloc.titre ? 10 : 0))
      if (bloc.titre) {
        pdf.subHeading(bloc.titre, { size: TAILLE_SOUS_TITRE_RAPPORT })
        pdf.setY(pdf.y + 1.5)
      }
      if (variante === 'jauge') {
        const item = bloc.items[0]
        pdf.gaugeChart(item?.valeur, {
          ...(bloc.max ? { max: bloc.max } : {}),
          ...(item?.libelle ? { label: item.libelle } : {}),
          ...(item?.affichage ? { affichage: item.affichage } : {}),
          ...(item?.ton ? { color: COULEUR_TON[item.ton] } : {}),
        })
      } else if (variante === 'anneau') {
        pdf.donutChart(
          bloc.items.map(it => ({
            label: it.libelle,
            value: it.valeur,
            color: COULEUR_TON[it.ton || bloc.ton || 'primary'],
            ...(it.affichage ? { affichage: it.affichage } : {}),
          })),
          {
            ...(bloc.max ? { max: bloc.max } : {}),
            ...(bloc.centre?.valeur ? { centreValeur: bloc.centre.valeur } : {}),
            ...(bloc.centre?.libelle ? { centreLibelle: bloc.centre.libelle } : {}),
          },
        )
      } else if (variante === 'radar') {
        pdf.radarChart(
          bloc.items.map(it => ({
            label: it.libelle,
            value: it.valeur,
            color: COULEUR_TON[it.ton || bloc.ton || 'primary'],
            ...(it.affichage ? { affichage: it.affichage } : {}),
          })),
          { ...(bloc.max ? { max: bloc.max } : {}) },
        )
      } else if (variante === 'courbes') {
        pdf.multiLineChart(
          (bloc.series || []).map(s => ({
            nom: s.nom,
            values: s.valeurs,
            ...(s.ton ? { color: COULEUR_TON[s.ton] } : {}),
          })),
          bloc.categories || [],
          { max: bloc.max || 100, fontSize: TAILLE_NOTE_RAPPORT },
        )
      } else if (variante === 'empile') {
        pdf.stackedBars(
          bloc.items.map(it => ({
            label: it.libelle,
            total: it.valeur,
            ...(it.affichage ? { affichage: it.affichage } : {}),
            segments: (it.segments || []).map(sg => ({
              value: sg.valeur,
              ...(sg.ton ? { color: COULEUR_TON[sg.ton] } : {}),
              ...(sg.libelle ? { label: sg.libelle } : {}),
            })),
          })),
          {
            proportion: true,
            ...(bloc.max ? { max: bloc.max } : {}),
            fontSize: TAILLE_NOTE_RAPPORT,
          },
        )
      } else if (variante === 'ligne') {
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
            showTrend: true,
            fontSize: TAILLE_NOTE_RAPPORT,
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
            labelWidth: 62,
            fontSize: TAILLE_CORPS_RAPPORT,
            valueSize: TAILLE_CORPS_RAPPORT,
          },
        )
      }
      if (bloc.note) {
        pdf.paragraph(bloc.note, TAILLE_NOTE_RAPPORT, { color: PDF_COLORS.gray, italic: true })
        pdf.setY(pdf.y + 2)
      }
    } else if (bloc.type === 'encadre') {
      if (suitBlocDense) pdf.setY(pdf.y + 1.5)
      pdf.infoBox(bloc.texte, {
        ...(bloc.titre ? { title: bloc.titre } : {}),
        tone: couleurEncadre(bloc.ton || 'info'),
        size: TAILLE_CORPS_RAPPORT,
        titleSize: TAILLE_SOUS_TITRE_RAPPORT,
      })
    } else if (bloc.type === 'note') {
      if (suitBlocDense) pdf.setY(pdf.y + 1.5)
      pdf.paragraph(bloc.texte, TAILLE_NOTE_RAPPORT, { color: PDF_COLORS.gray, italic: true })
    } else if (bloc.type === 'signatures') {
      if (suitBlocDense) pdf.setY(pdf.y + 2)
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
  const meta = rapport.meta
  const reference = meta.reference ? textePdf(meta.reference) : ''
  const pied = meta.confidentialite || branding.mentionConfidentialite || 'Document confidentiel'
  const titreEntete = [
    textePdf(meta.titre),
    meta.sousTitre ? textePdf(meta.sousTitre) : '',
    meta.annee ? textePdf(meta.annee) : '',
  ].filter(Boolean).join(' — ')
  const sousTitreEntete = reference ? `Réf. : ${reference}` : ''
  const periodeEntete = meta.periode ? textePdf(meta.periode) : ''
  let ratioLogo = 1.4286
  if (logo) {
    try {
      const props = (doc as any).getImageProperties?.(logo.dataUrl)
      if (props?.width && props?.height) ratioLogo = props.width / props.height
    } catch { /* ratio par défaut */ }
  }
  const hLogo = 9.5
  const wLogo = Math.min(22, hLogo * ratioLogo)

  for (let i = 2; i <= total; i++) {
    doc.setPage(i)
    // En-tête institutionnel : logo ANACIM à gauche, titre de surveillance au
    // centre (avec référence), page et période à droite, filet de séparation.
    if (logo) {
      try {
        doc.addImage(logo.dataUrl, logo.format, pdf.margin, 8.2, wLogo, hLogo)
      } catch { /* logo ignoré */ }
    }
    const centreX = pdf.pageW / 2
    const largeurCentre = Math.max(
      70,
      pdf.contentW - (logo ? wLogo + 4 : 0) - 42,
    )
    doc.setFont('times', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(...PDF_COLORS.gray)
    const lignesTitre = (doc.splitTextToSize(titreEntete, largeurCentre) as string[]).slice(0, 2)
    let yEntete = 10.2
    lignesTitre.forEach((ligne, idx) => doc.text(ligne, centreX, yEntete + idx * 4.1, { align: 'center' }))
    yEntete += Math.max(1, lignesTitre.length) * 4.1
    if (sousTitreEntete) {
      doc.setFont('times', 'italic')
      doc.setFontSize(7.5)
      doc.setTextColor(...PDF_COLORS.gray)
      doc.text(sousTitreEntete, centreX, yEntete + 0.2, { align: 'center' })
    }
    doc.setFont('times', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(`Page ${i} sur ${total}`, pdf.pageW - pdf.margin, 10.5, { align: 'right' })
    if (periodeEntete) {
      doc.setFont('times', 'normal')
      doc.setFontSize(8)
      doc.text(periodeEntete, pdf.pageW - pdf.margin, 14.6, { align: 'right' })
    }
    doc.setDrawColor(0x1f, 0x38, 0x64)
    doc.setLineWidth(0.4)
    doc.line(pdf.margin, 22.5, pdf.pageW - pdf.margin, 22.5)
  }
  const totalFinal = doc.getNumberOfPages()
  const piedGauche = reference
    ? (/^ANACIM\b/i.test(reference) ? `Réf. ${reference}` : `ANACIM — ${reference}`)
    : 'ANACIM — Document institutionnel'
  const mentionGauche = branding.piedPage ? branding.piedPage : pied
  // La page de garde possède déjà son pied institutionnel complet dans
  // coverPage (référence, confidentialité, co-branding) : le pied courant
  // n'est dessiné que sur les pages de contenu pour éviter doublons et
  // chevauchements avec le cadre de la page de garde.
  for (let i = 2; i <= totalFinal; i++) {
    doc.setPage(i)
    const yLigne1 = pdf.pageH - 14
    const yLigne2 = pdf.pageH - 7.5
    doc.setFont('times', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...PDF_COLORS.gray)
    doc.text(textePdf(piedGauche), pdf.margin, yLigne1)
    doc.text(`Page ${i} / ${totalFinal}`, pdf.pageW - pdf.margin, yLigne1, { align: 'right' })
    doc.setFontSize(7)
    doc.setTextColor(...PDF_COLORS.gray)
    const mentionPied = textePdf(`${mentionGauche} · Propulsé par AERORISQ IA`)
    const largeurTexte = doc.getTextWidth(mentionPied)
    const iconeTaille = logoAerorisq ? 3 : 0
    const iconeEcart = iconeTaille ? 1.6 : 0
    const largeurTotale = iconeTaille + iconeEcart + largeurTexte
    const departX = Math.max(pdf.margin, pdf.pageW / 2 - largeurTotale / 2)
    if (iconeTaille && logoAerorisq) {
      try {
        doc.addImage(logoAerorisq.dataUrl, logoAerorisq.format, departX, yLigne2 - 2.8, iconeTaille, iconeTaille)
      } catch { /* emblème ignoré */ }
    }
    doc.text(mentionPied, departX + iconeTaille + iconeEcart, yLigne2)
  }
}

async function construirePasse(
  rapport: RapportIANormalise,
  logo: LogoAnacim | null,
  logoAerorisq: LogoAerorisq | null,
  drapeau: LogoAnacim | null,
  pagesToc?: Record<string, number>,
): Promise<{ blob: Blob; pages: Record<string, number> }> {
  // Marge supérieure dédiée pour que le contenu ne touche jamais l'en-tête.
  const pdf = await creerRapportPdf({ margin: 24, marginTop: 31 })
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
    surtitre: meta.module === 'Surveillance' ? 'RAPPORT INSTITUTIONNEL DE SURVEILLANCE' : 'RAPPORT INSTITUTIONNEL ANACIM',
    ...(meta.equipeInspection && meta.equipeInspection.length > 0 ? { equipe: meta.equipeInspection } : {}),
    drapeauDataUrl: drapeau?.dataUrl ?? null,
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
  // Checklist : enchaîner les domaines sans page blanche (chaque domaine
  // garde son titre avec le début de son tableau) ; les rapports gardent une
  // nouvelle page par partie.
  const sectionsCompactes = rapport.meta.module === 'Checklist'
  rapport.sections.forEach((section, index) => {
    if (sectionsCompactes) {
      pdf.ensure(estimerHautSection(section, pdf.contentW))
    } else {
      pdf.addPage()
    }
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
  const [logo, logoAerorisq, drapeau] = await Promise.all([
    chargerLogoAnacim(),
    chargerLogoAerorisq(),
    chargerDrapeauSenegal(),
  ])
  const passe1 = await construirePasse(rapport, logo, logoAerorisq, drapeau)
  const passe2 = await construirePasse(rapport, logo, logoAerorisq, drapeau, passe1.pages)
  const stable = JSON.stringify(passe1.pages) === JSON.stringify(passe2.pages)
  if (stable) return passe2.blob
  // Rare : la taille du sommaire a décalé la pagination → une dernière passe.
  const passe3 = await construirePasse(rapport, logo, logoAerorisq, drapeau, passe2.pages)
  return passe3.blob
}
