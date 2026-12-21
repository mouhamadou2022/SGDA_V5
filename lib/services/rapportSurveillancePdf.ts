// lib/services/rapportSurveillancePdf.ts
// Builder PDF NATIF partagé du rapport de surveillance (style ANACIM).
// Source unique de vérité utilisée par :
//  - SurveillanceRapport.handleExportPDF (téléchargement côté inspecteur)
//  - dossierTransmission.ts (publication du rapport signé vers le portail exploitant)
// Reprend exactement la structure du rapport : couverture, sommaire, 12 sections.

'use client';

import { getSgsMaturiteLabel } from '@/lib/utils'
import { infosNiveauEcart, type InfosNiveauEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'
import { construireMetadonneesRapportSurveillance, REFERENTIEL_SURVEILLANCE_DEFAUT } from '@/lib/documents/socle'

export interface RapportSurveillanceData {
  surveillance: any;
  aerodrome?: any;
  profil?: any;
  /** checklistItems[surveillanceId] */
  items: any[];
  /** écarts liés à la surveillance */
  ecarts: any[];
  utilisateurs: any[];
  sections?: any;
  pageGardeFields?: Record<string, string>;
  dgNom?: string;
  reference: string;
}

const DEFAUT_SECTIONS = {
  resume: '',
  introduction: '',
  methodologie: '',
  equipe: '',
  deroulement: { preparation: '', reunionOuverture: '', verificationSite: '', reunionCloture: '' },
  preoccupations: '',
  recommandations: '',
  conclusion: '',
  resultsIntro: '',
  resultsAnalysis: '',
};

export const REFERENTIEL_DEFAUT = REFERENTIEL_SURVEILLANCE_DEFAUT;

export async function batirRapportSurveillancePdf(data: RapportSurveillanceData): Promise<Blob> {
  const { surveillance, aerodrome, profil, items, ecarts, utilisateurs, dgNom, reference } = data;
  const sections = { ...DEFAUT_SECTIONS, ...(data.sections || {}), deroulement: { ...DEFAUT_SECTIONS.deroulement, ...(data.sections?.deroulement || {}) } };
  const pageGardeFields = data.pageGardeFields || {};
  const evaluationSgs = surveillance?.sgs_evaluation_prepa ?? null;

  const { creerRapportPdf, PDF_COLORS } = await import('@/lib/services/pdfRapport');
  const pdf = await creerRapportPdf();

  const dateDebut = surveillance?.date_debut ? new Date(surveillance.date_debut).toLocaleDateString('fr-FR') : 'N/A';
  const dateFin = surveillance?.date_fin ? new Date(surveillance.date_fin).toLocaleDateString('fr-FR') : 'N/A';
  const scoreColor = (s: number) => (s >= 60 ? PDF_COLORS.green : s >= 40 ? PDF_COLORS.amber : PDF_COLORS.red);
  const couleurNiveau = (infos: InfosNiveauEcart) => {
    const niveau = infos.level
    if (niveau === 'critique' || niveau === 'absent') return PDF_COLORS.red
    if (niveau === 'eleve' || niveau === 'present' || niveau === 'approprie') return PDF_COLORS.amber
    if (niveau === 'faible' || niveau === 'operationnel' || niveau === 'efficace') return PDF_COLORS.green
    return PDF_COLORS.blue
  };
  const infosEcart = (e: any) => infosNiveauEcart(e, { evaluation: evaluationSgs });
  const fmt = (v: number | null | undefined): string => (v === null || v === undefined ? 'N/A' : String(v));
  const libelleTendance = (t?: string | null) => (
    t === 'hausse' ? 'en hausse' : t === 'baisse' ? 'en baisse' : 'stable'
  );

  const checklistStats = (() => {
    const total = items.length;
    const sa = items.filter(i => i.resultat === 'SA').length;
    const ns = items.filter(i => i.resultat === 'NS').length;
    const nv = items.filter(i => i.resultat === 'NV' || !i.resultat).length;
    const na = items.filter(i => i.resultat === 'NA').length;
    const taux = (sa + ns) > 0 ? Math.round((sa / (sa + ns)) * 100) : 0;
    return { total, sa, ns, nv, na, taux };
  })();

  // ── Page de garde (métadonnées normalisées par le socle) ──
  const metadonnees = construireMetadonneesRapportSurveillance({
    sections,
    pageGardeFields,
    surveillance,
    aerodrome,
    reference,
    dgNom,
  });
  pdf.coverPage({
    titre: metadonnees.titre,
    sousTitre: metadonnees.sousTitre,
    ref: metadonnees.reference,
    meta: [
      ['Ministère', pageGardeFields.ministere || 'MINISTÈRE DES TRANSPORTS TERRESTRES ET AÉRIENS'],
      ['Direction', pageGardeFields.direction || 'DIRECTION DE LA NAVIGATION AÉRIENNE ET DES AÉRODROMES'],
      ['Date de l\'inspection', pageGardeFields.dateInspection || metadonnees.dateInspection],
      ['Référentiel', pageGardeFields.referentiel || metadonnees.referentiel],
      ['Mandataire', dgNom || metadonnees.auteur],
      ['Version', pageGardeFields.version || metadonnees.version],
    ],
  });
  pdf.addPage();

  // ── Sommaire ───────────────────────────────────────────
  pdf.sectionTitle('SOMMAIRE');
  pdf.bulletList([
    '1. Résumé exécutif',
    '2. Introduction et contexte',
    '3. Méthodologie',
    '4. Équipe d\'inspection',
    '5. Déroulement de la surveillance',
    '6. Résultats de l\'inspection',
    '7. Préoccupations de sécurité',
    '8. Non-conformités identifiées',
    '9. Recommandations',
    '10. Conclusion',
    '11. Annexes',
    '12. Signatures des inspecteurs',
  ]);
  pdf.addPage();

  // ── 1. Résumé exécutif ─────────────────────────────────
  pdf.sectionTitle('1. RÉSUMÉ EXÉCUTIF');
  pdf.paragraphsFromHtml(sections.resume || 'À compléter...');

  // ── 2. Introduction et contexte ────────────────────────
  pdf.sectionTitle('2. INTRODUCTION ET CONTEXTE');
  pdf.paragraphsFromHtml(sections.introduction || 'À compléter...');

  // ── 3. Méthodologie ─────────────────────────────────────
  pdf.sectionTitle('3. MÉTHODOLOGIE');
  pdf.paragraphsFromHtml(sections.methodologie || 'À compléter...');

  // ── 4. Équipe d'inspection ──────────────────────────────
  pdf.sectionTitle('4. ÉQUIPE D\'INSPECTION');
  const membres = utilisateurs.filter(u => surveillance?.equipe_ids?.includes(u.id));
  if (membres.length === 0) {
    pdf.paragraph('Aucune équipe assignée.', 9.5);
  } else {
    pdf.table({
      head: [['Nom', 'Fonction', 'Rôle']],
      body: membres.map(u => [
        `${u.prenom || ''} ${u.nom || ''}`,
        Array.isArray(u.specialites) ? u.specialites.join(', ') : (u.specialites || u.service || '-'),
        (u.role === 'chef_equipe' || u.id === surveillance?.chef_id) ? 'Chef d\'équipe' : 'Inspecteur',
      ]),
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 64 },
        2: { cellWidth: 40, halign: 'center' },
      },
      fontSize: 8.5,
    });
  }

  // ── 5. Déroulement de la surveillance ───────────────────
  pdf.sectionTitle('5. DÉROULEMENT DE LA SURVEILLANCE');
  const derouleItems: Array<[string, string]> = [
    ['5.1 Préparation', sections.deroulement.preparation],
    ['5.2 Réunion d\'ouverture', sections.deroulement.reunionOuverture],
    ['5.3 Vérification sur site', sections.deroulement.verificationSite],
    ['5.4 Réunion de clôture', sections.deroulement.reunionCloture],
  ];
  for (const [titre, contenu] of derouleItems) {
    if (contenu) {
      pdf.subHeading(titre);
      pdf.paragraphsFromHtml(contenu);
    }
  }
  if (!derouleItems.some(([, c]) => c)) {
    pdf.paragraph('À compléter...', 9.5);
  }

  // ── 6. Résultats de l'inspection ────────────────────────
  pdf.sectionTitle('6. RÉSULTATS DE L\'INSPECTION');
  if (sections.resultsIntro) {
    pdf.subHeading('Introduction des résultats');
    pdf.paragraphsFromHtml(sections.resultsIntro);
  }
  pdf.subHeading('6.1 Score de risque');
  const scoreGlobal = profil?.score_global ?? null;
  pdf.paragraph(`Score global : ${fmt(scoreGlobal)}/100 (tendance : ${libelleTendance(profil?.tendance)})`, 10);
  const c1 = profil?.c1;
  const c1AvecMaturite = typeof c1 === 'number' && Number.isFinite(c1)
    ? `${fmt(c1)}/100 (${getSgsMaturiteLabel(c1)})`
    : 'N/A';
  pdf.kvTable([
    ['C1 — Maturité SGS', c1AvecMaturite],
    ['C2 — Efficacité PAC', `${fmt(profil?.c2)}/100`],
    ['C3 — Conformité', `${fmt(profil?.c3)}/100`],
    ['C4 — Charge critique', `${fmt(profil?.c4)}/100`],
    ['C5 — Résilience', `${fmt(profil?.c5)}/100`],
  ]);

  pdf.subHeading('6.2 Taux de conformité');
  pdf.kpiBoxes([
    { value: String(checklistStats.sa), label: 'Satisfaisant (SA)', color: PDF_COLORS.green },
    { value: String(checklistStats.ns), label: 'Non satisfaisant (NS)', color: PDF_COLORS.red },
    { value: String(checklistStats.nv), label: 'Non vérifié (NV)', color: PDF_COLORS.amber },
    { value: `${checklistStats.taux}%`, label: 'Taux de conformité', color: scoreColor(checklistStats.taux) },
  ]);
  pdf.paragraph(`Taux de conformité (SA / (SA + NS), NV et NA exclus) : ${checklistStats.taux}%`, 9.5);
  const critCount = ecarts.filter(e => infosEcart(e).kind === 'risque' && infosEcart(e).level === 'critique').length;
  if (critCount > 0) {
    pdf.infoBox(`${critCount} écart(s) critique(s) nécessitent une action immédiate.`, { title: 'Avertissement', tone: 'red' });
  }

  pdf.subHeading('6.3 Détail par domaine');
  const byDomaine: Record<string, { sa: number; ns: number; nv: number; na: number }> = {};
  items.forEach(item => {
    if (!byDomaine[item.domaine]) byDomaine[item.domaine] = { sa: 0, ns: 0, nv: 0, na: 0 };
    if (item.resultat === 'SA') byDomaine[item.domaine].sa++;
    else if (item.resultat === 'NS') byDomaine[item.domaine].ns++;
    else if (item.resultat === 'NA') byDomaine[item.domaine].na++;
    else if (item.resultat === 'NV' || !item.resultat) byDomaine[item.domaine].nv++;
  });
  const domaineRows = Object.entries(byDomaine).map(([domaine, st]) => {
    const dTaux = (st.sa + st.ns) > 0 ? Math.round((st.sa / (st.sa + st.ns)) * 100) : 0;
    return [domaine, String(st.sa), String(st.ns), String(st.nv), String(st.na), `${dTaux}%`];
  });
  if (domaineRows.length === 0) {
    pdf.paragraph('Aucun domaine évalué.', 9.5);
  } else {
    pdf.table({
      head: [['Domaine', 'SA', 'NS', 'NV', 'NA', 'Taux']],
      body: domaineRows.map(([domaine, sa, ns, nv, na, taux]) => [domaine, sa, ns, nv, na, taux]),
      columnStyles: {
        0: { cellWidth: 92 },
        1: { cellWidth: 14, halign: 'center' },
        2: { cellWidth: 14, halign: 'center' },
        3: { cellWidth: 14, halign: 'center' },
        4: { cellWidth: 14, halign: 'center' },
        5: { cellWidth: 18, halign: 'center' },
      },
      didParseCell: (d: any) => {
        if (d.section === 'body' && d.column.index === 5) {
          const val = Number(String(d.cell.raw).replace('%', ''));
          if (Number.isFinite(val)) {
            d.cell.styles.textColor = scoreColor(val);
            d.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });
  }
  if (sections.resultsAnalysis) {
    pdf.subHeading('Analyse approfondie des résultats');
    pdf.paragraphsFromHtml(sections.resultsAnalysis);
  }

  // ── 7. Préoccupations de sécurité ───────────────────────
  pdf.sectionTitle('7. PRÉOCCUPATIONS DE SÉCURITÉ');
  pdf.paragraphsFromHtml(sections.preoccupations || 'Aucune préoccupation majeure identifiée.');

  // ── 8. Non-conformités identifiées ──────────────────────
  pdf.sectionTitle('8. NON-CONFORMITÉS IDENTIFIÉES');
  if (ecarts.length === 0) {
    pdf.paragraph('Aucun écart constaté.', 9.5);
  } else {
    const lignesEcarts = ecarts.map((e: any) => {
      const infos = infosEcart(e);
      return {
        infos,
        niveau: infos.label,
        statut: libelleStatutEcart(e.statut),
        domaine: e.domaine || '—',
      };
    });
    pdf.paragraph(`${ecarts.length} écart(s) identifié(s). Synthèse ci-dessous ; la liste détaillée figure dans l'annexe 11.`, 9.5);

    const compter = (valeurs: string[]) => {
      const map = new Map<string, number>();
      for (const v of valeurs) map.set(v, (map.get(v) || 0) + 1);
      return [...map.entries()].map(([label, n]) => [label, String(n)] as [string, string]);
    };

    pdf.subHeading('Répartition par niveau / maturité');
    pdf.table({
      head: [['Niveau / Maturité', 'Nombre']],
      body: compter(lignesEcarts.map(l => l.niveau)),
      columnStyles: { 0: { cellWidth: 130 }, 1: { cellWidth: 36, halign: 'center' } },
      fontSize: 8.5,
    });

    pdf.subHeading('Répartition par statut');
    pdf.table({
      head: [['Statut', 'Nombre']],
      body: compter(lignesEcarts.map(l => l.statut)),
      columnStyles: { 0: { cellWidth: 130 }, 1: { cellWidth: 36, halign: 'center' } },
      fontSize: 8.5,
    });

    pdf.subHeading('Répartition par domaine');
    pdf.table({
      head: [['Domaine', 'Nombre']],
      body: compter(lignesEcarts.map(l => l.domaine)),
      columnStyles: { 0: { cellWidth: 130 }, 1: { cellWidth: 36, halign: 'center' } },
      fontSize: 8.5,
    });

    const critiques = lignesEcarts.filter(l => l.infos.kind === 'risque' && l.infos.level === 'critique').length;
    if (critiques > 0) {
      pdf.paragraph(`${critiques} écart(s) de niveau critique à traiter en priorité (délai PAC : 3 jours).`, 9, { bold: true, color: PDF_COLORS.red });
    }
  }

  // ── 9. Recommandations ──────────────────────────────────
  pdf.sectionTitle('9. RECOMMANDATIONS');
  pdf.paragraphsFromHtml(sections.recommandations || 'À compléter...');

  // ── 10. Conclusion ──────────────────────────────────────
  pdf.sectionTitle('10. CONCLUSION');
  pdf.paragraphsFromHtml(sections.conclusion || 'À compléter...');

  // ── 11. Annexes ─────────────────────────────────────────
  pdf.sectionTitle('11. ANNEXES');
  pdf.paragraph('Les annexes détaillées sont disponibles dans le dossier de surveillance.', 9.5, { italic: true });
  if (ecarts.length > 0) {
    const lignesAnnexe = ecarts.map((e: any) => {
      const infos = infosEcart(e);
      return {
        infos,
        cellules: [
          e.reference || '—',
          e.libelle || '—',
          infos.label,
          libelleStatutEcart(e.statut),
        ] as string[],
      };
    });
    pdf.subHeading(`Écarts constatés (${ecarts.length})`);
    pdf.table({
      head: [['Référence', 'Libellé', 'Niveau / Maturité', 'Statut']],
      body: lignesAnnexe.map(l => l.cellules),
      columnStyles: {
        0: { cellWidth: 38 },
        1: { cellWidth: 72 },
        2: { cellWidth: 26, halign: 'center' },
        3: { cellWidth: 30, halign: 'center' },
      },
      didParseCell: (d: any) => {
        if (d.section === 'body' && d.column.index === 2) {
          const item = lignesAnnexe[d.row.index];
          if (item) {
            d.cell.styles.textColor = couleurNiveau(item.infos);
            d.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });
  }

  // ── 12. Signatures des inspecteurs ──────────────────────
  pdf.sectionTitle('12. SIGNATURES DES INSPECTEURS');
  const signaturesRapport = Array.isArray(surveillance?.signatures_rapport)
    ? surveillance.signatures_rapport
    : [];
  if (signaturesRapport.length === 0) {
    pdf.paragraph('Aucune signature enregistrée.', 9.5, { italic: true });
  } else {
    pdf.table({
      head: [['Inspecteur', 'Date de signature']],
      body: signaturesRapport.map((s: any) => [
        s.signataire_nom || s.signataire_id || '—',
        s.date_signature ? new Date(s.date_signature).toLocaleDateString('fr-FR') : '—',
      ]),
      columnStyles: {
        0: { cellWidth: 112 },
        1: { cellWidth: 54, halign: 'center' },
      },
      fontSize: 8.5,
    });
  }

  pdf.drawFooter(`ANACIM — Rapport de surveillance — ${aerodrome?.code_oaci || 'rapport'}`);
  return pdf.blob();
}
