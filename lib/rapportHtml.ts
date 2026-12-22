// lib/rapportHtml.ts
// Générateurs HTML partagés entre SurveillanceRapport.tsx et reportAgent.ts
// Toutes les fonctions sont pures — elles prennent les données en paramètres.

export function generateEquipeTableHtml(
  membres: Array<{ prenom?: string; nom?: string; service?: string; specialites?: string | string[]; role?: string; id?: string }>,
  chefId?: string,
): string {
  if (membres.length === 0) return '<p>Aucune équipe assignée</p>';
  let html = '<table class="table"><thead><tr><th>Nom</th><th>Fonction</th><th>Rôle</th></tr></thead><tbody>';
  for (const u of membres) {
    const specs = Array.isArray(u.specialites) ? u.specialites.join(', ') : (u.specialites || u.service || '-');
    const role = u.role === 'expert_externe'
      ? 'Expert externe'
      : (u.role === 'chef_equipe' || u.id === chefId) ? "Chef d'équipe" : 'Inspecteur';
    html += `<tr><td>${`${u.prenom || ''} ${u.nom || ''}`.trim()}</td><td>${specs}</td><td>${role}</td></tr>`;
  }
  html += '</tbody></table>';
  return html;
}

import { infosNiveauEcart } from '@/lib/ecarts/niveauEcart';
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart';

export function generateEcartsTableHtml(
  ecarts: Array<{
    reference: string
    libelle: string
    niveau_risque: string
    statut: string
    domaine?: string
    niveau_maturite?: string
    ref_reglementaire?: string
  }>,
): string {
  if (ecarts.length === 0) return '<p>Aucun écart constaté</p>';
  const aDesSgs = ecarts.some(e => (e.domaine || '').toUpperCase() === 'SGS');
  let html = `<table class="table"><thead><tr><th>Référence</th><th>Libellé</th><th>${aDesSgs ? 'Niveau / Maturité' : 'Niveau'}</th><th>Statut</th></tr></thead><tbody>`;
  for (const e of ecarts) {
    const infos = infosNiveauEcart(e);
    html += `<tr><td class="code-oaci-badge">${e.reference}</td><td>${e.libelle}</td><td><span class="${infos.badgeClass}">${infos.label}</span></td><td>${libelleStatutEcart(e.statut)}</td></tr>`;
  }
  html += '</tbody></table>';
  return html;
}

export function generateResultsSimpleHtml(
  stats: { total: number; sa: number; ns: number; nv: number },
): string {
  const denominator = stats.sa + stats.ns;
  const taux = denominator > 0 ? Math.round((stats.sa / denominator) * 100) : 0;
  const color = taux >= 70 ? '#0b7a54' : taux >= 50 ? '#945c0c' : '#bd3434';
  return `
    <div>
      <h3>Synthèse des constats</h3>
      <ul>
        <li>Satisfaisant (SA): ${stats.sa}</li>
        <li>Non satisfaisant (NS): ${stats.ns}</li>
        <li>Non vérifié (NV): ${stats.nv}</li>
        <li><strong>Taux de conformité: ${taux}%</strong></li>
      </ul>
      <div class="progress h-2 mt-2">
        <div class="progress-bar" style="width: ${taux}%; background-color: ${color}"></div>
      </div>
    </div>`;
}
