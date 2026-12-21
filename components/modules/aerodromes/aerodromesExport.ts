// components/modules/aerodromes/aerodromesExport.ts
// Exports PDF du module Aérodromes (liste filtrée et fiche aérodrome) —
// construits comme documents normalisés et rendus par le MOTEUR PARTAGÉ des
// rapports ANACIM (même charte, garde, sommaire, en-tête, logo, pagination).

import { downloadBlob } from '@/lib/pdfGenerator';
import { toast } from '@/lib/toast';
import {
  collecterPaquetRapport,
  construireRapportDepuisPaquet,
  rendreRapportPdf,
} from '@/lib/documents/rapports';
import type {
  Aerodrome, Certification, Homologation, Ecart, Surveillance, ProfilRisque,
} from '@/lib/store';

type Notify = typeof toast;

export interface ContexteFiche {
  profilsRisque: Record<string, ProfilRisque>;
  certifications: Certification[] | undefined;
  homologations: Homologation[] | undefined;
  ecarts: Ecart[];
  surveillances: Surveillance[];
}

/** Export PDF de la liste filtrée. */
export async function exporterListePDF(args: {
  aerodromes: Aerodrome[];
  profilsRisque: Record<string, ProfilRisque>;
  setExporting: (v: boolean) => void;
  notify: Notify;
}): Promise<void> {
  const { aerodromes: filteredAerodromes, profilsRisque, setExporting, notify } = args;
  if (filteredAerodromes.length === 0) {
    notify('warning', 'Aucun aérodrome à exporter', 'La liste filtrée est vide');
    return;
  }
  setExporting(true);
  try {
    const paquet = collecterPaquetRapport(
      { module: 'global', instruction: `Liste filtrée de ${filteredAerodromes.length} aérodrome(s).` },
      { aerodromes: filteredAerodromes, profilsRisque },
    );
    const dateJour = new Date().toISOString().slice(0, 10);
    const rapport = construireRapportDepuisPaquet(paquet, {
      titre: 'LISTE DES AÉRODROMES',
      sousTitre: `Liste filtrée — ${filteredAerodromes.length} aérodrome(s) — ${new Date().toLocaleDateString('fr-FR')}`,
      reference: `ANACIM/DNAA/AERODROMES/LISTE/${dateJour.replace(/-/g, '')}`,
    });
    const blob = await rendreRapportPdf(rapport);
    downloadBlob(blob, `aerodromes-liste-${dateJour}.pdf`);
    notify('success', 'Rapport PDF généré', `${filteredAerodromes.length} aérodromes`);
  } catch (error) {
    console.error('Erreur export liste PDF:', error);
    notify('error', 'Échec export PDF', error instanceof Error ? error.message : 'Erreur inconnue');
  } finally {
    setExporting(false);
  }
}

/** Export PDF de la fiche d'un aérodrome. */
export async function exporterFichePDF(args: {
  aero: Aerodrome;
  ctx: ContexteFiche;
  setExporting: (v: boolean) => void;
  closeExportModal: () => void;
  notify: Notify;
}): Promise<void> {
  const { aero, ctx, setExporting, closeExportModal, notify } = args;
  const { profilsRisque, certifications, homologations, ecarts, surveillances } = ctx;
  setExporting(true);
  closeExportModal();
  try {
    const paquet = collecterPaquetRapport(
      { module: 'aerodrome', aerodromeId: aero.id },
      {
        aerodromes: [aero],
        profilsRisque,
        certifications: certifications || [],
        homologations: homologations || [],
        ecarts: ecarts || [],
        surveillances: surveillances || [],
      },
    );
    const rapport = construireRapportDepuisPaquet(paquet);
    const blob = await rendreRapportPdf(rapport);
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(blob, `fiche-${aero.code_oaci}-${date}.pdf`);
    notify('success', 'Fiche PDF générée', aero.code_oaci);
  } catch (error) {
    console.error('Erreur export fiche PDF:', error);
    notify('error', 'Échec export PDF', error instanceof Error ? error.message : 'Erreur inconnue');
  } finally {
    setExporting(false);
  }
}
